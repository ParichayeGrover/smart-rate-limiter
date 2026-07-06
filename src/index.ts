/**
 * smart-rate-limiter
 *
 * Multi-server API rate limiting middleware for Express and Fastify.
 * - Token bucket, sliding window, and fixed window algorithms
 * - Atomic Redis operations via Lua for race-free counting
 * - Semantic caching backed by Qdrant vector search
 * - Graceful in-memory fallback for zero-config local development
 *
 * See README.md for full usage.
 */

export { rateLimiter } from './middleware/rateLimiter';
export { fastifyRateLimiter } from './middleware/fastify';

export { TokenBucket } from './algorithms/tokenBucket';
export { SlidingWindow } from './algorithms/slidingWindow';
export { FixedWindow } from './algorithms/fixedWindow';

export { MemoryStorage } from './storage/memory';
export { RedisStorage } from './storage/redis';
export { SqliteStore } from './storage/sqlite';
export { QdrantStore, cosineSimilarity } from './storage/qdrant';

export { Embedder } from './semantic/embedder';
export { SemanticCache } from './semantic/cache';

export { parseDuration } from './config/defaults';

export type {
  Algorithm,
  DurationString,
  RateLimiterOptions,
  RateLimitContext,
  RateLimitDecision,
  RateLimitState,
  SemanticCacheOptions,
  SemanticCacheEntry,
  SemanticCacheHit,
  StorageDriver,
  TierLimit,
  GenericRequest,
  GenericResponse,
  NextFunction,
} from './types';
