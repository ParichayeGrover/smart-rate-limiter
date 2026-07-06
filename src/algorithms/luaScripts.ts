/**
 * Redis Lua scripts. Each script is atomic — Redis executes it in a single
 * step, so multiple app instances hitting the same key can never lose a
 * decrement or double-refund a bucket.
 *
 * All scripts return `{allowed:int, remaining:int, resetAt:int}` so the JS
 * caller can treat them uniformly.
 */

export const TOKEN_BUCKET_LUA = `
local key       = KEYS[1]
local capacity  = tonumber(ARGV[1])
local rate_ps   = tonumber(ARGV[2])
local cost      = tonumber(ARGV[3])
local now       = tonumber(ARGV[4])

local state       = redis.call('HMGET', key, 'tokens', 'last_refill')
local tokens      = tonumber(state[1]) or capacity
local last_refill = tonumber(state[2]) or now

local elapsed_ms = math.max(0, now - last_refill)
local refill     = (elapsed_ms / 1000.0) * rate_ps
tokens = math.min(capacity, tokens + refill)

local allowed = 0
if tokens >= cost then
  tokens = tokens - cost
  allowed = 1
end

redis.call('HMSET', key, 'tokens', tokens, 'last_refill', now)
redis.call('PEXPIRE', key, math.ceil((capacity / math.max(rate_ps, 0.001)) * 1000))

local reset_at = now + math.ceil(((capacity - tokens) / math.max(rate_ps, 0.001)) * 1000)
return { allowed, math.floor(tokens), reset_at }
`;

export const SLIDING_WINDOW_LUA = `
local key       = KEYS[1]
local capacity  = tonumber(ARGV[1])
local cost      = tonumber(ARGV[3])
local now       = tonumber(ARGV[4])
local window_ms = tonumber(ARGV[6])

local window_start = now - window_ms
redis.call('ZREMRANGEBYSCORE', key, 0, window_start)

local count = tonumber(redis.call('ZCARD', key) or 0)
local allowed = 0
if count + cost <= capacity then
  for i = 1, cost do
    redis.call('ZADD', key, now, now .. '-' .. i .. '-' .. math.random())
  end
  allowed = 1
  count = count + cost
end

redis.call('PEXPIRE', key, window_ms + 1000)

local remaining = math.max(0, capacity - count)
local reset_at = now + window_ms
return { allowed, remaining, reset_at }
`;

export const FIXED_WINDOW_LUA = `
local key       = KEYS[1]
local capacity  = tonumber(ARGV[1])
local cost      = tonumber(ARGV[3])
local now       = tonumber(ARGV[4])
local window_ms = tonumber(ARGV[6])

local bucket = math.floor(now / window_ms)
local bucket_key = key .. ':' .. bucket

local count = tonumber(redis.call('GET', bucket_key) or '0')
local allowed = 0
if count + cost <= capacity then
  count = count + cost
  redis.call('SET', bucket_key, count, 'PX', window_ms + 1000)
  allowed = 1
end

local remaining = math.max(0, capacity - count)
local reset_at = (bucket + 1) * window_ms
return { allowed, remaining, reset_at }
`;
