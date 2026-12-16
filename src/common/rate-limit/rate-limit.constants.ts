/** Nest metadata key for `@RateLimit()` policy configuration. */
export const RATE_LIMIT_METADATA_KEY = 'resqgrid:rate-limit';

/** Redis key namespace: rate-limit:{policyName}:{identityHmac} */
export const RATE_LIMIT_KEY_PREFIX = 'rate-limit';

/** Minimum length for RATE_LIMIT_HASH_SECRET. */
export const RATE_LIMIT_HASH_SECRET_MIN_LENGTH = 32;

/** Common sliding-window lengths used by API policies. */
export const RATE_LIMIT_WINDOW_15_MINUTES_SECONDS = 15 * 60;
export const RATE_LIMIT_WINDOW_1_HOUR_SECONDS = 60 * 60;

/**
 * Atomic sliding-window log across N buckets (Redis Sorted Sets).
 *
 * KEYS[i]   = sorted-set key for bucket i
 * ARGV[1]   = N (bucket count)
 * ARGV[2]   = unique request member (avoids score collisions)
 * ARGV[3..] = repeating pairs of (limit, windowSeconds) per bucket
 *
 * Uses Redis TIME for authoritative timestamps.
 * Checks every bucket (after removing expired scores) before ZADD on any.
 * On block: returns {0, retryAfterSeconds} without incrementing.
 * On allow: ZADD + PEXPIRE for every bucket, returns {1, 0}.
 */
export const RATE_LIMIT_SLIDING_WINDOW_SCRIPT = `
local n = tonumber(ARGV[1])
local member = ARGV[2]
local time = redis.call('TIME')
local now_ms = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)

local blocked = false
local max_retry_s = 0

for i = 1, n do
  local key = KEYS[i]
  local limit = tonumber(ARGV[2 + (i - 1) * 2 + 1])
  local window_s = tonumber(ARGV[2 + (i - 1) * 2 + 2])
  local window_ms = window_s * 1000
  local cutoff = now_ms - window_ms

  redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
  local count = redis.call('ZCARD', key)

  if count >= limit then
    blocked = true
    local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
    local retry_s = window_s
    if oldest[2] ~= nil then
      local retry_ms = tonumber(oldest[2]) + window_ms - now_ms
      retry_s = math.max(1, math.ceil(retry_ms / 1000))
    end
    if retry_s > max_retry_s then
      max_retry_s = retry_s
    end
  end
end

if blocked then
  return {0, max_retry_s}
end

for i = 1, n do
  local key = KEYS[i]
  local window_s = tonumber(ARGV[2 + (i - 1) * 2 + 2])
  local window_ms = window_s * 1000
  redis.call('ZADD', key, now_ms, member)
  redis.call('PEXPIRE', key, window_ms)
end

return {1, 0}
`.trim();
