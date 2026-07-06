import type { SemanticCacheEntry, SemanticCacheHit } from '../types';
import { DEFAULT_SEMANTIC_COLLECTION, DEFAULT_SEMANTIC_DIMENSION } from '../config/defaults';

/**
 * Qdrant client wrapper. When Qdrant is unreachable or the SDK cannot be
 * loaded, this store transparently falls back to an in-memory vector index
 * that scans linearly. That keeps semantic caching functional in dev and
 * in tests.
 */
export class QdrantStore {
  private collection: string;
  private dimension: number;
  private inMemory: SemanticCacheEntry[] = [];
  private client?: {
    upsert(collection: string, args: unknown): Promise<unknown>;
    search(collection: string, args: unknown): Promise<Array<{ id: string | number; score: number; payload?: unknown }>>;
    getCollections(): Promise<unknown>;
    createCollection(collection: string, args: unknown): Promise<unknown>;
  };

  constructor(collection = DEFAULT_SEMANTIC_COLLECTION, dimension = DEFAULT_SEMANTIC_DIMENSION) {
    this.collection = collection;
    this.dimension = dimension;
  }

  static async connect(opts: {
    url?: string;
    apiKey?: string;
    collection?: string;
    dimension?: number;
  }): Promise<QdrantStore> {
    const store = new QdrantStore(
      opts.collection ?? DEFAULT_SEMANTIC_COLLECTION,
      opts.dimension ?? DEFAULT_SEMANTIC_DIMENSION,
    );

    if (!opts.url) return store;

    try {
      const mod = await import('@qdrant/js-client-rest');
      const Ctor = (mod as unknown as {
        QdrantClient: new (opts: { url: string; apiKey?: string }) => NonNullable<QdrantStore['client']>;
      }).QdrantClient;

      const client = new Ctor({ url: opts.url, apiKey: opts.apiKey });
      store.client = client;

      try {
        await client.createCollection(store.collection, {
          vectors: { size: store.dimension, distance: 'Cosine' },
        });
      } catch {
        // Collection likely exists — ignore.
      }
    } catch {
      // qdrant client not installed / connection failed — keep in-memory fallback.
    }
    return store;
  }

  async upsert(entry: SemanticCacheEntry): Promise<void> {
    if (this.client) {
      try {
        await this.client.upsert(this.collection, {
          points: [
            {
              id: entry.id,
              vector: entry.vector,
              payload: {
                key: entry.key,
                route: entry.route,
                ...entry.payload,
              },
            },
          ],
        });
        return;
      } catch {
        // fall through to in-memory
      }
    }
    const existing = this.inMemory.findIndex((e) => e.id === entry.id);
    if (existing >= 0) this.inMemory[existing] = entry;
    else this.inMemory.push(entry);
  }

  async search(vector: number[], threshold: number, route?: string): Promise<SemanticCacheHit | null> {
    if (this.client) {
      try {
        const res = await this.client.search(this.collection, {
          vector,
          limit: 1,
          score_threshold: threshold,
          filter: route
            ? { must: [{ key: 'route', match: { value: route } }] }
            : undefined,
        });
        const top = res[0];
        if (!top || top.score < threshold) return null;
        const payload = top.payload as {
          key: string;
          route: string;
          status: number;
          body: unknown;
          headers?: Record<string, string>;
          createdAt: number;
        };
        return {
          score: top.score,
          entry: {
            id: String(top.id),
            key: payload.key,
            route: payload.route,
            vector,
            payload: {
              status: payload.status,
              body: payload.body,
              headers: payload.headers,
              createdAt: payload.createdAt,
            },
          },
        };
      } catch {
        // fall through
      }
    }

    // In-memory linear scan
    let best: SemanticCacheHit | null = null;
    for (const e of this.inMemory) {
      if (route && e.route !== route) continue;
      const score = cosineSimilarity(vector, e.vector);
      if (score >= threshold && (!best || score > best.score)) {
        best = { score, entry: e };
      }
    }
    return best;
  }

  async close(): Promise<void> {
    // Qdrant client has no explicit close.
    this.inMemory = [];
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
