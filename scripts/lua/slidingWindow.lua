-- Atomic sliding window rate limiter.
-- KEYS[1] = window key (sorted set)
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
