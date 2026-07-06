import type {
  GenericRequest,
  GenericResponse,
  NextFunction,
  RateLimitContext,
  RateLimitDecision,
  RateLimiterOptions,
  StorageDriver,
} from '../types';
import { MemoryStorage } from '../storage/memory';
import { RedisStorage } from '../storage/redis';
import { SqliteStore } from '../storage/sqlite';
import { SemanticCache } from '../semantic/cache';
import { captureResponse } from './interceptor';
import { parseDuration, resolveOptions } from '../config/defaults';

interface Middleware {
  (req: GenericRequest, res: GenericResponse, next: NextFunction): void | Promise<void>;
  close(): Promise<void>;
  storage: StorageDriver;
  sqlite: SqliteStore;
  cache?: SemanticCache;
}

/**
 * Build the rate-limit middleware. Compatible with Express and Fastify's
 * express-style adapter. Returns a callable middleware with an attached
 * `.close()` method so callers can shut down storage cleanly.
 */
export function rateLimiter(userOptions: RateLimiterOptions = {}): Middleware {
  const options = resolveOptions(userOptions);
  const state: {
    storage?: StorageDriver;
    sqlite?: SqliteStore;
    cache?: SemanticCache;
    ready?: Promise<void>;
  } = {};

  state.ready = (async () => {
    state.storage = options.redis
      ? await RedisStorage.connect(options.redis).catch(() => new MemoryStorage())
      : new MemoryStorage();

    state.sqlite = await SqliteStore.open(options.sqlite);

    if (options.tiers) {
      for (const [tier, limit] of Object.entries(options.tiers)) {
        const windowMs = parseDuration(limit.window, 60_000);
        state.sqlite.setTierLimit(tier, { max: limit.max, window: windowMs });
      }
    }

    if (options.semanticCache) {
      state.cache = await SemanticCache.create(options.semanticCache);
    }
  })();

  const mw = (async (req: GenericRequest, res: GenericResponse, next: NextFunction) => {
    try {
      await state.ready;

      if (options.skip?.(req)) return next();

      const route = getRoute(req);
      const key = (options.keyGenerator ?? defaultKey)(req);
      const tier = (options.identifyTier ?? (() => 'free'))(req);
      const cost = options.routeCost?.[route] ?? 1;

      const tierLimit = state.sqlite?.getTierLimit(tier);
      const maxTokens = tierLimit?.max ?? options.max;
      const tierWindow = tierLimit?.window;
      const windowMs =
        typeof tierWindow === 'number'
          ? tierWindow
          : parseDuration(tierWindow ?? options.window, 60_000);

      if (cost === 0) {
        setHeaders(res, options.headers, { limit: maxTokens, remaining: maxTokens, resetAt: Date.now() + windowMs });
        return next();
      }

      // Semantic cache lookup (before consuming a token).
      let cacheHit = false;
      if (state.cache && state.cache.isEnabledFor(route)) {
        const text = extractSemanticText(req);
        if (text) {
          const hit = await state.cache.lookup(text, route);
          if (hit) {
            cacheHit = true;
            setHeaders(res, options.headers, {
              limit: maxTokens,
              remaining: maxTokens,
              resetAt: Date.now() + windowMs,
              cacheHit: true,
            });
            state.sqlite?.logDecision({
              ts: Date.now(),
              key, route, tier,
              allowed: true, cost: 0, cacheHit: true,
            });
            return respond(res, hit.entry.payload.status, hit.entry.payload.body);
          }
        }
      }

      const decision = await state.storage!.check({
        key: `ratelimit:${tier}:${key}:${route}`,
        capacity: maxTokens,
        refillRatePerMs: maxTokens / Math.max(windowMs, 1),
        cost,
        algorithm: options.algorithm,
        windowMs,
        now: Date.now(),
      });

      setHeaders(res, options.headers, decision);
      recordCtx(options, {
        key, route, tier, cost,
        limit: decision.limit,
        remaining: decision.remaining,
        resetAt: decision.resetAt,
        allowed: decision.allowed,
        cacheHit,
      }, state.sqlite);

      if (!decision.allowed) {
        options.onLimitReached?.({
          key, route, tier, cost,
          limit: decision.limit, remaining: decision.remaining,
          resetAt: decision.resetAt, allowed: false, cacheHit,
        });
        return respond(res, options.statusCode, options.message);
      }

      // Wrap response so we can populate the semantic cache after the handler.
      if (state.cache && state.cache.isEnabledFor(route)) {
        const text = extractSemanticText(req);
        if (text) {
          captureResponse(res, (captured) => {
            if (captured.status >= 200 && captured.status < 300) {
              void state.cache!.store_(text, route, key, {
                status: captured.status,
                body: captured.body,
                headers: captured.headers,
              });
            }
          });
        }
      }

      return next();
    } catch (err) {
      // Never fail-open silently. Let the caller decide.
      return next(err);
    }
  }) as Middleware;

  mw.close = async () => {
    await state.storage?.close();
    state.sqlite?.close();
    await state.cache?.close();
  };
  Object.defineProperty(mw, 'storage', { get: () => state.storage });
  Object.defineProperty(mw, 'sqlite', { get: () => state.sqlite });
  Object.defineProperty(mw, 'cache', { get: () => state.cache });

  return mw;
}

function defaultKey(req: GenericRequest): string {
  const uid = req.user?.id;
  if (uid !== undefined) return `u:${uid}`;
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return `ip:${fwd.split(',')[0].trim()}`;
  if (Array.isArray(fwd) && fwd.length) return `ip:${fwd[0]}`;
  return `ip:${req.ip ?? req.socket?.remoteAddress ?? 'unknown'}`;
}

function getRoute(req: GenericRequest): string {
  return (req.path ?? stripQuery(req.originalUrl ?? req.url ?? '/')) as string;
}

function stripQuery(u: string): string {
  const q = u.indexOf('?');
  return q === -1 ? u : u.slice(0, q);
}

function setHeaders(
  res: GenericResponse,
  enabled: boolean,
  decision: Pick<RateLimitDecision, 'limit' | 'remaining' | 'resetAt'> & { cacheHit?: boolean; retryAfterMs?: number },
): void {
  if (!enabled) return;
  const setter = res.set?.bind(res);
  const write = (name: string, value: string) => {
    if (setter) setter(name, value);
    else res.setHeader?.(name, value);
  };
  write('X-RateLimit-Limit', String(decision.limit));
  write('X-RateLimit-Remaining', String(decision.remaining));
  write('X-RateLimit-Reset', String(Math.ceil(decision.resetAt / 1000)));
  if (decision.cacheHit) write('X-Cache-Hit', 'true');
  if (decision.retryAfterMs && decision.retryAfterMs > 0) {
    write('Retry-After', String(Math.ceil(decision.retryAfterMs / 1000)));
  }
}

function respond(res: GenericResponse, status: number, body: unknown): void {
  if (res.status) res.status(status);
  else res.statusCode = status;

  if (typeof body === 'string') {
    if (res.send) res.send(body);
    else {
      res.setHeader?.('Content-Type', 'text/plain; charset=utf-8');
      res.end(body);
    }
    return;
  }

  if (res.json) res.json(body ?? { message: 'Too many requests' });
  else {
    res.setHeader?.('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body ?? { message: 'Too many requests' }));
  }
}

function extractSemanticText(req: GenericRequest): string | null {
  const method = (req.method ?? 'GET').toUpperCase();
  if (method === 'GET') {
    const url = req.originalUrl ?? req.url ?? '';
    const q = url.indexOf('?');
    return q === -1 ? null : url.slice(q + 1);
  }
  const body = req.body;
  if (!body) return null;
  try {
    return typeof body === 'string' ? body : JSON.stringify(body);
  } catch {
    return null;
  }
}

function recordCtx(
  options: RateLimiterOptions,
  ctx: RateLimitContext,
  sqlite?: SqliteStore,
): void {
  options.onRequest?.(ctx);
  sqlite?.logDecision({
    ts: Date.now(),
    key: ctx.key,
    route: ctx.route,
    tier: ctx.tier,
    allowed: ctx.allowed,
    cost: ctx.cost,
    cacheHit: ctx.cacheHit,
  });
}
