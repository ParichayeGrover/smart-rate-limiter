import { randomUUID } from 'crypto';
import { Embedder } from './embedder';
import { QdrantStore } from '../storage/qdrant';
import {
  DEFAULT_SEMANTIC_COLLECTION,
  DEFAULT_SEMANTIC_DIMENSION,
  DEFAULT_SEMANTIC_THRESHOLD,
  DEFAULT_SEMANTIC_TTL,
  parseDuration,
} from '../config/defaults';
import type { SemanticCacheHit, SemanticCacheOptions } from '../types';

/**
 * Semantic cache. Wraps the vector store + embedder into a single API that
 * the middleware can call:
 *
 *   const hit = await cache.lookup(text, route);
 *   if (hit) return hit.entry.payload;
 *   ... run handler ...
 *   await cache.store(text, route, key, { status, body });
 */
export class SemanticCache {
  private embedder: Embedder;
  private store?: QdrantStore;
  private threshold: number;
  private ttlMs: number;
  private routes: Set<string>;
  private dimension: number;

  private constructor(store: QdrantStore | undefined, opts: SemanticCacheOptions) {
    this.dimension = opts.dimension ?? DEFAULT_SEMANTIC_DIMENSION;
    this.embedder = new Embedder(this.dimension);
    this.store = store;
    this.threshold = opts.threshold ?? DEFAULT_SEMANTIC_THRESHOLD;
    this.ttlMs = parseDuration(opts.ttl ?? DEFAULT_SEMANTIC_TTL, 24 * 60 * 60 * 1000);
    this.routes = new Set(opts.routes ?? []);
  }

  static async create(opts: SemanticCacheOptions): Promise<SemanticCache> {
    const store = await QdrantStore.connect({
      url: opts.qdrantUrl,
      apiKey: opts.qdrantApiKey,
      collection: opts.collection ?? DEFAULT_SEMANTIC_COLLECTION,
      dimension: opts.dimension ?? DEFAULT_SEMANTIC_DIMENSION,
    });
    return new SemanticCache(store, opts);
  }

  /** Whether semantic cache applies to a specific route. */
  isEnabledFor(route: string): boolean {
    if (this.routes.size === 0) return false;
    if (this.routes.has(route)) return true;
    for (const pattern of this.routes) {
      if (matches(pattern, route)) return true;
    }
    return false;
  }

  async lookup(text: string, route: string): Promise<SemanticCacheHit | null> {
    if (!this.store) return null;
    const vector = this.embedder.embed(text);
    const hit = await this.store.search(vector, this.threshold, route);
    if (!hit) return null;

    // Enforce TTL client-side because Qdrant does not TTL points natively.
    if (Date.now() - hit.entry.payload.createdAt > this.ttlMs) return null;
    return hit;
  }

  async store_(
    text: string,
    route: string,
    key: string,
    payload: { status: number; body: unknown; headers?: Record<string, string> },
  ): Promise<void> {
    if (!this.store) return;
    const vector = this.embedder.embed(text);
    await this.store.upsert({
      id: randomUUID(),
      key,
      route,
      vector,
      payload: { ...payload, createdAt: Date.now() },
    });
  }

  async close(): Promise<void> {
    await this.store?.close();
  }
}

function matches(pattern: string, route: string): boolean {
  if (pattern === route) return true;
  if (pattern.endsWith('*')) return route.startsWith(pattern.slice(0, -1));
  return false;
}
