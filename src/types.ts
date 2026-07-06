/**
 * Public type surface for smart-rate-limiter.
 *
 * These interfaces are the contract between callers (Express / Fastify apps)
 * and the middleware. Everything that a user can pass in or receive is
 * declared here.
 */

import type { IncomingMessage, ServerResponse } from 'http';

export type Algorithm = 'token-bucket' | 'sliding-window' | 'fixed-window';

export type DurationString =
  | `${number}ms`
  | `${number}s`
  | `${number}m`
  | `${number}h`
  | `${number}d`;

/**
 * Minimal request/response shape we depend on. Compatible with Express, Fastify
 * (raw), and plain http. We deliberately avoid importing framework types so
 * the package works even if the caller only installs one of them.
 */
export interface GenericRequest extends IncomingMessage {
  ip?: string;
  path?: string;
  originalUrl?: string;
  url?: string;
  body?: unknown;
  method?: string;
  user?: { id?: string | number; plan?: string } & Record<string, unknown>;
  [key: string]: unknown;
}

export interface GenericResponse extends ServerResponse {
  status?(code: number): GenericResponse;
  json?(payload: unknown): GenericResponse;
  send?(payload: unknown): GenericResponse;
  set?(name: string, value: string): GenericResponse;
  [key: string]: unknown;
}

export type NextFunction = (err?: unknown) => void;

export interface TierLimit {
  max: number;
  window: DurationString | number;
}

export interface SemanticCacheOptions {
  /** Qdrant URL, e.g. http://localhost:6333 */
  qdrantUrl?: string;
  /** Qdrant API key for hosted deployments. */
  qdrantApiKey?: string;
  /** Which embedding model to use. `minilm` is a local hashing fallback. */
  embeddingModel?: 'minilm' | 'hash';
  /** Cosine similarity threshold above which a cached response is returned. */
  threshold?: number;
  /** TTL for cached entries. */
  ttl?: DurationString | number;
  /** Routes on which semantic caching is enabled. */
  routes?: string[];
  /** Collection name in Qdrant. Defaults to `smart_rate_limiter_cache`. */
  collection?: string;
  /** Dimension of the embedding vector. */
  dimension?: number;
}

export interface RateLimiterOptions {
  /** Max tokens/requests per window. */
  max?: number;
  /** Rolling window, e.g. '1m', '30s', or milliseconds number. */
  window?: DurationString | number;
  /** Which algorithm to run inside the limiter. */
  algorithm?: Algorithm;

  /** Redis connection URL. When omitted, in-memory fallback is used. */
  redis?: string;
  /** Optional REST token when talking to Upstash serverless Redis. */
  redisToken?: string;

  /** Optional SQLite database path. When omitted, an in-memory config store is used. */
  sqlite?: string;

  /** Per-route cost weight. Values of 0 skip counting entirely. */
  routeCost?: Record<string, number>;
  /** Per-tier limit overrides. */
  tiers?: Record<string, TierLimit>;

  /** Compute a stable key for the caller (defaults to IP). */
  keyGenerator?: (req: GenericRequest) => string;
  /** Compute the caller's tier (defaults to `free`). */
  identifyTier?: (req: GenericRequest) => string;

  /** Called after each request with metrics info (does not block the request). */
  onLimitReached?: (info: RateLimitContext) => void;
  onRequest?: (info: RateLimitContext) => void;

  /** Semantic cache configuration (opt-in per route). */
  semanticCache?: SemanticCacheOptions;

  /** Attach helpful X-RateLimit-* headers on the response. Defaults to true. */
  headers?: boolean;
  /** HTTP status code returned when a request is denied. Default 429. */
  statusCode?: number;
  /** Message body returned when a request is denied. */
  message?: string | Record<string, unknown>;

  /** Standard exposed for tests: skip counting in specific circumstances. */
  skip?: (req: GenericRequest) => boolean;
}

export interface RateLimitContext {
  key: string;
  route: string;
  tier: string;
  cost: number;
  limit: number;
  remaining: number;
  resetAt: number;
  allowed: boolean;
  cacheHit: boolean;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  limit: number;
  resetAt: number;
  retryAfterMs: number;
}

export interface RateLimitState {
  key: string;
  tokens: number;
  lastRefill: number;
}

export interface StorageDriver {
  /**
   * Run the configured algorithm atomically. Returns the decision.
   */
  check(params: {
    key: string;
    capacity: number;
    refillRatePerMs: number;
    cost: number;
    algorithm: Algorithm;
    windowMs: number;
    now: number;
  }): Promise<RateLimitDecision>;

  /** Cleanup connections; safe to call multiple times. */
  close(): Promise<void>;
}

export interface SemanticCacheEntry {
  id: string;
  key: string;
  route: string;
  vector: number[];
  payload: {
    status: number;
    body: unknown;
    headers?: Record<string, string>;
    createdAt: number;
  };
}

export interface SemanticCacheHit {
  entry: SemanticCacheEntry;
  score: number;
}
