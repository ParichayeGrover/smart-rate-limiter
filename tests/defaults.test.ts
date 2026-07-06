import { parseDuration, resolveOptions } from '../src/config/defaults';

describe('parseDuration', () => {
  it('parses various units', () => {
    expect(parseDuration('500ms', 0)).toBe(500);
    expect(parseDuration('2s', 0)).toBe(2000);
    expect(parseDuration('3m', 0)).toBe(180_000);
    expect(parseDuration('1h', 0)).toBe(3_600_000);
    expect(parseDuration('1d', 0)).toBe(86_400_000);
  });

  it('accepts raw numbers', () => {
    expect(parseDuration(1234, 0)).toBe(1234);
  });

  it('returns fallback for invalid input', () => {
    expect(parseDuration('not-a-duration' as never, 999)).toBe(999);
    expect(parseDuration(undefined, 999)).toBe(999);
  });
});

describe('resolveOptions', () => {
  it('fills in defaults', () => {
    const r = resolveOptions(undefined);
    expect(r.max).toBe(100);
    expect(r.window).toBe('1m');
    expect(r.algorithm).toBe('token-bucket');
    expect(r.statusCode).toBe(429);
    expect(r.headers).toBe(true);
  });

  it('respects overrides', () => {
    const r = resolveOptions({ max: 42, window: '10s', algorithm: 'sliding-window' });
    expect(r.max).toBe(42);
    expect(r.window).toBe('10s');
    expect(r.algorithm).toBe('sliding-window');
  });
});
