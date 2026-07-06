-- Atomic fixed window rate limiter.
-- KEYS[1] = base key (bucket boundary is appended)
-- ARGV[1] = capacity
-- ARGV[3] = cost
-- ARGV[4] = now (ms since epoch)
-- ARGV[6] = window_ms
-- Returns: { allowed, remaining, reset_at }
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
