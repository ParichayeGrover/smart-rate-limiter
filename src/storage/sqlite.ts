import type { TierLimit } from '../types';

interface DatabaseLike {
  prepare(sql: string): PreparedStatement;
  exec(sql: string): unknown;
  close(): void;
}

interface PreparedStatement {
  run(...params: unknown[]): { changes: number };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

type BetterSqlite3Ctor = new (path: string, opts?: { readonly?: boolean }) => DatabaseLike;

/**
 * SQLite-backed configuration + analytics store. Chosen for microsecond reads
 * of route/tier config (RAM-cached after first read) and cheap append-only
 * analytics that never blocks the request path.
 *
 * When better-sqlite3 is not installed or a path is not provided, the store
 * transparently falls back to an in-memory object of the same shape.
 */
export class SqliteStore {
  private db?: DatabaseLike;
  private memory = {
    rules: new Map<string, TierLimit>(),
    analytics: [] as Array<{
      ts: number;
      key: string;
      route: string;
      tier: string;
      allowed: number;
      cost: number;
      cacheHit: number;
    }>,
  };

  private cache = new Map<string, TierLimit>();

  private constructor(db?: DatabaseLike) {
    this.db = db;
  }

  static async open(path?: string): Promise<SqliteStore> {
    if (!path) return new SqliteStore(undefined);
    try {
      const mod = await import('better-sqlite3');
      const Ctor = (mod.default ?? (mod as unknown as { default: BetterSqlite3Ctor })) as BetterSqlite3Ctor;
      const db = new Ctor(path);
      const store = new SqliteStore(db);
      store.initSchema();
      return store;
    } catch {
      return new SqliteStore(undefined);
    }
  }

  private initSchema(): void {
    if (!this.db) return;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tier_limits (
        tier TEXT PRIMARY KEY,
        max INTEGER NOT NULL,
        window_ms INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS analytics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        key TEXT NOT NULL,
        route TEXT NOT NULL,
        tier TEXT NOT NULL,
        allowed INTEGER NOT NULL,
        cost INTEGER NOT NULL,
        cache_hit INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_analytics_ts ON analytics(ts);
      CREATE INDEX IF NOT EXISTS idx_analytics_key ON analytics(key);
    `);
  }

  setTierLimit(tier: string, limit: TierLimit & { windowMs?: number }): void {
    const windowMs = typeof limit.window === 'number' ? limit.window : (limit.windowMs ?? 60_000);
    this.cache.set(tier, limit);
    if (this.db) {
      this.db.prepare(
        `INSERT INTO tier_limits(tier, max, window_ms) VALUES(?, ?, ?)
           ON CONFLICT(tier) DO UPDATE SET max=excluded.max, window_ms=excluded.window_ms`,
      ).run(tier, limit.max, windowMs);
    } else {
      this.memory.rules.set(tier, limit);
    }
  }

  getTierLimit(tier: string): TierLimit | undefined {
    const cached = this.cache.get(tier);
    if (cached) return cached;

    if (this.db) {
      const row = this.db.prepare('SELECT max, window_ms FROM tier_limits WHERE tier = ?').get(tier) as
        | { max: number; window_ms: number }
        | undefined;
      if (row) {
        const val: TierLimit = { max: row.max, window: row.window_ms };
        this.cache.set(tier, val);
        return val;
      }
      return undefined;
    }
    return this.memory.rules.get(tier);
  }

  logDecision(entry: {
    ts: number;
    key: string;
    route: string;
    tier: string;
    allowed: boolean;
    cost: number;
    cacheHit: boolean;
  }): void {
    const row = {
      ts: entry.ts,
      key: entry.key,
      route: entry.route,
      tier: entry.tier,
      allowed: entry.allowed ? 1 : 0,
      cost: entry.cost,
      cacheHit: entry.cacheHit ? 1 : 0,
    };
    if (this.db) {
      this.db.prepare(
        `INSERT INTO analytics(ts, key, route, tier, allowed, cost, cache_hit)
         VALUES(?, ?, ?, ?, ?, ?, ?)`,
      ).run(row.ts, row.key, row.route, row.tier, row.allowed, row.cost, row.cacheHit);
    } else {
      this.memory.analytics.push(row);
    }
  }

  analyticsSince(sinceTs: number): Array<{
    ts: number; key: string; route: string; tier: string; allowed: number; cost: number; cacheHit: number;
  }> {
    if (this.db) {
      return this.db
        .prepare('SELECT ts, key, route, tier, allowed, cost, cache_hit as cacheHit FROM analytics WHERE ts >= ? ORDER BY ts DESC')
        .all(sinceTs) as Array<{ ts: number; key: string; route: string; tier: string; allowed: number; cost: number; cacheHit: number }>;
    }
    return this.memory.analytics.filter((r) => r.ts >= sinceTs).sort((a, b) => b.ts - a.ts);
  }

  close(): void {
    try {
      this.db?.close();
    } catch {
      // ignore
    }
    this.cache.clear();
  }
}
