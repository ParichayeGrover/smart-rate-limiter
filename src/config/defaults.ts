import type { RateLimiterOptions, DurationString } from '../types';

export const DEFAULT_MAX = 100;
export const DEFAULT_WINDOW: DurationString = '1m';
export const DEFAULT_ALGORITHM = 'token-bucket' as const;
export const DEFAULT_STATUS = 429;
export const DEFAULT_MESSAGE = 'Too many requests, please slow down.';
export const DEFAULT_SEMANTIC_THRESHOLD = 0.88;
export const DEFAULT_SEMANTIC_TTL: DurationString = '24h';
export const DEFAULT_SEMANTIC_COLLECTION = 'smart_rate_limiter_cache';
export const DEFAULT_SEMANTIC_DIMENSION = 128;
export const DEFAULT_HEADERS = true;

/**
 * Parse a duration string like `'1m'` or a raw millisecond number into ms.
 * Accepts: ms | s | m | h | d.
 */
export function parseDuration(input: DurationString | number | undefined, fallback: number): number {
  if (input === undefined || input === null) return fallback;
  if (typeof input === 'number' && Number.isFinite(input)) return input;
  if (typeof input !== 'string') return fallback;

  const match = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/.exec(input.trim());
  if (!match) return fallback;

  const value = parseFloat(match[1]);
  const unit = match[2];
  switch (unit) {
    case 'ms': return value;
    case 's': return value * 1000;
    case 'm': return value * 60 * 1000;
    case 'h': return value * 60 * 60 * 1000;
    case 'd': return value * 24 * 60 * 60 * 1000;
    default: return fallback;
  }
}

export function resolveOptions(options: RateLimiterOptions | undefined): Required<
  Pick<RateLimiterOptions,
    'max' | 'window' | 'algorithm' | 'statusCode' | 'message' | 'headers'
  >
> & RateLimiterOptions {
  const opts = options ?? {};
  return {
    ...opts,
    max: opts.max ?? DEFAULT_MAX,
    window: opts.window ?? DEFAULT_WINDOW,
    algorithm: opts.algorithm ?? DEFAULT_ALGORITHM,
    statusCode: opts.statusCode ?? DEFAULT_STATUS,
    message: opts.message ?? DEFAULT_MESSAGE,
    headers: opts.headers ?? DEFAULT_HEADERS,
  };
}
