import { MemoryStorage } from '../storage/memory';
import type { RateLimitDecision } from '../types';

export class SlidingWindow {
  private storage = new MemoryStorage();

  constructor(
    private capacity: number,
    private windowMs: number,
  ) {}

  async consume(key: string, cost = 1, now = Date.now()): Promise<RateLimitDecision> {
    return this.storage.check({
      key,
      capacity: this.capacity,
      refillRatePerMs: this.capacity / Math.max(this.windowMs, 1),
      cost,
      algorithm: 'sliding-window',
      windowMs: this.windowMs,
      now,
    });
  }
}
