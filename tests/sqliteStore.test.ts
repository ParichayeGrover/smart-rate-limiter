import { SqliteStore } from '../src/storage/sqlite';

describe('SqliteStore (in-memory fallback)', () => {
  it('stores and reads tier limits', async () => {
    const store = await SqliteStore.open(undefined);
    store.setTierLimit('pro', { max: 1000, window: 60_000 });
    const limit = store.getTierLimit('pro');
    expect(limit?.max).toBe(1000);
    store.close();
  });

  it('returns undefined for unknown tier', async () => {
    const store = await SqliteStore.open(undefined);
    expect(store.getTierLimit('mystery')).toBeUndefined();
    store.close();
  });

  it('records analytics rows', async () => {
    const store = await SqliteStore.open(undefined);
    const ts = Date.now();
    store.logDecision({
      ts, key: 'u:1', route: '/api/x', tier: 'free',
      allowed: true, cost: 1, cacheHit: false,
    });
    store.logDecision({
      ts: ts + 1, key: 'u:1', route: '/api/x', tier: 'free',
      allowed: false, cost: 1, cacheHit: true,
    });
    const rows = store.analyticsSince(ts);
    expect(rows.length).toBe(2);
    expect(rows[0].ts).toBeGreaterThanOrEqual(rows[1].ts);
    store.close();
  });

  it('gracefully handles a bad SQLite path by falling back', async () => {
    const store = await SqliteStore.open('/does/not/exist/nope.sqlite');
    expect(store).toBeDefined();
    store.setTierLimit('free', { max: 10, window: 1000 });
    expect(store.getTierLimit('free')?.max).toBe(10);
    store.close();
  });
});
