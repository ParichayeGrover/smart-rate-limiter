import type { Algorithm, RateLimitDecision, StorageDriver } from '../types';
import { TOKEN_BUCKET_LUA, SLIDING_WINDOW_LUA, FIXED_WINDOW_LUA } from '../algorithms/luaScripts';

type RedisLike = {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
  quit(): Promise<'OK'>;
  disconnect?(): void;
  status?: string;
};

interface RedisConstructor {
  new (url: string, opts?: Record<string, unknown>): RedisLike;
}

/**
 * Redis-backed distributed storage driver.
 *
 * Race-free: every algorithm is expressed as an atomic Lua script so multiple
 * app instances hitting the same key never lose a decrement.
 */
export class RedisStorage implements StorageDriver {
  private client: RedisLike;

  constructor(client: RedisLike) {
    this.client = client;
  }

  static async connect(url: string): Promise<RedisStorage> {
    const mod = await import('ioredis');
    const Ctor = (mod.default ?? (mod as unknown as { Redis: RedisConstructor }).Redis) as unknown as RedisConstructor;
    const client = new Ctor(url, {
      maxRetriesPerRequest: 2,
      enableAutoPipelining: true,
      lazyConnect: false,
    });
    return new RedisStorage(client);
  }

  async check(params: {
    key: string;
    capacity: number;
    refillRatePerMs: number;
    cost: number;
    algorithm: Algorithm;
    windowMs: number;
    now: number;
  }): Promise<RateLimitDecision> {
    const script = this.scriptFor(params.algorithm);
    const result = (await this.client.eval(
      script,
      1,
      params.key,
      params.capacity,
      params.refillRatePerMs * 1000, // pass tokens per second to Lua
      params.cost,
      params.now,
      params.windowMs,
    )) as [number, number, number];

    const [allowed, remaining, resetAt] = result;
    return {
      allowed: allowed === 1,
      remaining: Math.max(0, remaining),
      limit: params.capacity,
      resetAt,
      retryAfterMs: allowed === 1 ? 0 : Math.max(0, resetAt - params.now),
    };
  }

  private scriptFor(algorithm: Algorithm): string {
    switch (algorithm) {
      case 'sliding-window':
        return SLIDING_WINDOW_LUA;
      case 'fixed-window':
        return FIXED_WINDOW_LUA;
      case 'token-bucket':
      default:
        return TOKEN_BUCKET_LUA;
    }
  }

  async close(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect?.();
    }
  }
}
