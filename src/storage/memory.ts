import type { Algorithm, RateLimitDecision, StorageDriver } from '../types';

/**
 * In-memory storage driver. Zero external dependencies. Used as a graceful
 * fallback when neither Redis nor a persistent store is available (Mode 1 in
 * the guide) and inside tests to keep them hermetic.
 *
 * Not distributed-safe — a single Node process only. That is the whole point:
 * it means you don't need Redis for local development.
 */
export class MemoryStorage implements StorageDriver {
  private buckets = new Map<string, { tokens: number; lastRefill: number }>();
  private windows = new Map<string, number[]>();
  private fixed = new Map<string, { count: number; windowStart: number }>();

  async check(params: {
    key: string;
    capacity: number;
    refillRatePerMs: number;
    cost: number;
    algorithm: Algorithm;
    windowMs: number;
    now: number;
  }): Promise<RateLimitDecision> {
    switch (params.algorithm) {
      case 'sliding-window':
        return this.slidingWindow(params);
      case 'fixed-window':
        return this.fixedWindow(params);
      case 'token-bucket':
      default:
        return this.tokenBucket(params);
    }
  }

  private tokenBucket(params: {
    key: string;
    capacity: number;
    refillRatePerMs: number;
    cost: number;
    now: number;
  }): RateLimitDecision {
    const state = this.buckets.get(params.key) ?? {
      tokens: params.capacity,
      lastRefill: params.now,
    };

    const elapsed = Math.max(0, params.now - state.lastRefill);
    const refill = elapsed * params.refillRatePerMs;
    let tokens = Math.min(params.capacity, state.tokens + refill);

    const allowed = tokens >= params.cost;
    if (allowed) tokens -= params.cost;

    this.buckets.set(params.key, { tokens, lastRefill: params.now });

    const resetAt = params.now + Math.ceil((params.capacity - tokens) / Math.max(params.refillRatePerMs, 1e-9));
    const retryAfterMs = allowed ? 0 : Math.ceil((params.cost - tokens) / Math.max(params.refillRatePerMs, 1e-9));

    return {
      allowed,
      remaining: Math.max(0, Math.floor(tokens)),
      limit: params.capacity,
      resetAt,
      retryAfterMs,
    };
  }

  private slidingWindow(params: {
    key: string;
    capacity: number;
    cost: number;
    windowMs: number;
    now: number;
  }): RateLimitDecision {
    const windowStart = params.now - params.windowMs;
    const stamps = (this.windows.get(params.key) ?? []).filter((t) => t > windowStart);

    const allowed = stamps.length + params.cost <= params.capacity;
    if (allowed) {
      for (let i = 0; i < params.cost; i++) stamps.push(params.now);
    }
    this.windows.set(params.key, stamps);

    const remaining = Math.max(0, params.capacity - stamps.length);
    const resetAt = stamps.length > 0 ? stamps[0] + params.windowMs : params.now + params.windowMs;
    const retryAfterMs = allowed ? 0 : Math.max(0, resetAt - params.now);

    return { allowed, remaining, limit: params.capacity, resetAt, retryAfterMs };
  }

  private fixedWindow(params: {
    key: string;
    capacity: number;
    cost: number;
    windowMs: number;
    now: number;
  }): RateLimitDecision {
    const bucketStart = Math.floor(params.now / params.windowMs) * params.windowMs;
    const state = this.fixed.get(params.key);
    let count = 0;
    if (state && state.windowStart === bucketStart) count = state.count;

    const allowed = count + params.cost <= params.capacity;
    if (allowed) count += params.cost;
    this.fixed.set(params.key, { count, windowStart: bucketStart });

    const resetAt = bucketStart + params.windowMs;
    return {
      allowed,
      remaining: Math.max(0, params.capacity - count),
      limit: params.capacity,
      resetAt,
      retryAfterMs: allowed ? 0 : Math.max(0, resetAt - params.now),
    };
  }

  async close(): Promise<void> {
    this.buckets.clear();
    this.windows.clear();
    this.fixed.clear();
  }
}
