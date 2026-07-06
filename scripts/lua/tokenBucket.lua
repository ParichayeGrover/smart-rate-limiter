-- Atomic token-bucket rate limiter.
-- KEYS[1] = bucket key
-- ARGV[1] = capacity
-- ARGV[2] = refill rate (tokens per second)
-- ARGV[3] = cost
-- ARGV[4] = now (ms since epoch)
-- Returns: { allowed, remaining, reset_at }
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
