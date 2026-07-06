import { TokenBucket } from '../src/algorithms/tokenBucket';
import { SlidingWindow } from '../src/algorithms/slidingWindow';
import { FixedWindow } from '../src/algorithms/fixedWindow';

describe('TokenBucket', () => {
  it('allows requests up to capacity then denies', async () => {
    const bucket = new TokenBucket(5, 5 / 60_000);
    const key = 'user-1';
    const now = 1_000_000;

    for (let i = 0; i < 5; i++) {
      const d = await bucket.consume(key, 1, now + i);
      expect(d.allowed).toBe(true);
    }
    const d = await bucket.consume(key, 1, now + 6);
    expect(d.allowed).toBe(false);
    expect(d.remaining).toBe(0);
  });

  it('refills tokens over time', async () => {
    const bucket = new TokenBucket(10, 10 / 1000);
    const key = 'user-2';

    for (let i = 0; i < 10; i++) {
      await bucket.consume(key, 1, 0);
    }
    const denied = await bucket.consume(key, 1, 0);
    expect(denied.allowed).toBe(false);

    const later = await bucket.consume(key, 1, 1000);
    expect(later.allowed).toBe(true);
  });

  it('honors cost weighting', async () => {
    const bucket = new TokenBucket(10, 10 / 60_000);
    const d = await bucket.consume('user-3', 3, 0);
    expect(d.allowed).toBe(true);
    expect(d.remaining).toBe(7);
    const d2 = await bucket.consume('user-3', 8, 0);
    expect(d2.allowed).toBe(false);
  });
});

describe('SlidingWindow', () => {
  it('respects capacity within window', async () => {
    const sw = new SlidingWindow(3, 1000);
    for (let i = 0; i < 3; i++) {
      const d = await sw.consume('k', 1, 100);
      expect(d.allowed).toBe(true);
    }
    const denied = await sw.consume('k', 1, 200);
    expect(denied.allowed).toBe(false);
  });

  it('allows again after window slides', async () => {
    const sw = new SlidingWindow(2, 1000);
    await sw.consume('k2', 1, 0);
    await sw.consume('k2', 1, 100);
    const denied = await sw.consume('k2', 1, 200);
    expect(denied.allowed).toBe(false);

    const later = await sw.consume('k2', 1, 1500);
    expect(later.allowed).toBe(true);
  });
});

describe('FixedWindow', () => {
  it('resets on window boundary', async () => {
    const fw = new FixedWindow(2, 1000);
    const a = await fw.consume('k', 1, 100);
    const b = await fw.consume('k', 1, 200);
    const c = await fw.consume('k', 1, 300);
    expect(a.allowed).toBe(true);
    expect(b.allowed).toBe(true);
    expect(c.allowed).toBe(false);

    const d = await fw.consume('k', 1, 1100);
    expect(d.allowed).toBe(true);
  });
});
