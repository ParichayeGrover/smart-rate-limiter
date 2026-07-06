import { MemoryStorage } from '../storage/memory';
import type { RateLimitDecision } from '../types';

/**
 * Pure-JS token-bucket. Useful for tests and the in-memory fallback path.
 * Semantics match the Lua script exactly so that swapping storage does not
 * change observable behavior.
 */
export class TokenBucket {
  private storage = new MemoryStorage();

  constructor(
    private capacity: number,
    private refillRatePerMs: number,
  ) {}

  async consume(key: string, cost = 1, now = Date.now()): Promise<RateLimitDecision> {
    return this.storage.check({
      key,
      capacity: this.capacity,
      refillRatePerMs: this.refillRatePerMs,
      cost,
      algorithm: 'token-bucket',
      windowMs: Math.ceil(this.capacity / Math.max(this.refillRatePerMs, 1e-9)),
      now,
    });
  }
}
