/** OTP lifetime in Redis. */
export const OTP_TTL_SECONDS = 60;

/** Redis key namespace: otp:{purpose}:{userId} */
export const OTP_KEY_PREFIX = 'otp';

/** OTP purpose for registration email verification. */
export const OTP_PURPOSE_REGISTRATION = 'registration';

/** Minimum length for OTP_HASH_SECRET. */
export const OTP_HASH_SECRET_MIN_LENGTH = 32;

/**
 * Atomically compare the stored OTP hash and delete only on match.
 * KEYS[1] = otp key, ARGV[1] = submitted HMAC hex.
 * Returns 1 on success, 0 otherwise.
 */
export const OTP_CONSUME_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if not current then
  return 0
end
if current == ARGV[1] then
  redis.call('DEL', KEYS[1])
  return 1
end
return 0
`.trim();
