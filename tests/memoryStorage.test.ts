import { MemoryStorage } from '../src/storage/memory';

describe('MemoryStorage', () => {
  it('token-bucket exposes correct limit and remaining', async () => {
    const s = new MemoryStorage();
    const d = await s.check({
      key: 'a', capacity: 10, refillRatePerMs: 10 / 60_000,
      cost: 1, algorithm: 'token-bucket', windowMs: 60_000, now: 0,
    });
    expect(d.limit).toBe(10);
    expect(d.remaining).toBe(9);
    expect(d.allowed).toBe(true);
  });

  it('sliding-window denies once capacity is used', async () => {
    const s = new MemoryStorage();
    for (let i = 0; i < 3; i++) {
      await s.check({
        key: 'sw', capacity: 3, refillRatePerMs: 3 / 1000,
        cost: 1, algorithm: 'sliding-window', windowMs: 1000, now: 100,
      });
    }
    const denied = await s.check({
      key: 'sw', capacity: 3, refillRatePerMs: 3 / 1000,
      cost: 1, algorithm: 'sliding-window', windowMs: 1000, now: 100,
    });
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterMs).toBeGreaterThan(0);
  });

  it('fixed-window resets on boundary', async () => {
    const s = new MemoryStorage();
    const a = await s.check({
      key: 'fw', capacity: 1, refillRatePerMs: 1 / 1000,
      cost: 1, algorithm: 'fixed-window', windowMs: 1000, now: 0,
    });
    const b = await s.check({
      key: 'fw', capacity: 1, refillRatePerMs: 1 / 1000,
      cost: 1, algorithm: 'fixed-window', windowMs: 1000, now: 500,
    });
    const c = await s.check({
      key: 'fw', capacity: 1, refillRatePerMs: 1 / 1000,
      cost: 1, algorithm: 'fixed-window', windowMs: 1000, now: 1500,
    });
    expect(a.allowed).toBe(true);
    expect(b.allowed).toBe(false);
    expect(c.allowed).toBe(true);
  });
});
