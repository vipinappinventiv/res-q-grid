/** OTP lifetime in Redis. */
export const OTP_TTL_SECONDS = 60;

/**
 * Shared cooldown between registration OTP delivery and POST /auth/resend-otp.
 * No fixed maximum resend count — only this cooldown gates retries.
 */
export const OTP_RESEND_COOLDOWN_SECONDS = 60;

/** Redis key namespace: otp:{purpose}:{userId} */
export const OTP_KEY_PREFIX = 'otp';

/** Redis key namespace: otp:resend-cooldown:{purpose}:{userId} */
export const OTP_RESEND_COOLDOWN_KEY_PREFIX = 'otp:resend-cooldown';

/** OTP purpose for registration email verification. */
export const OTP_PURPOSE_REGISTRATION = 'registration';

/** OTP purpose for forgot-password / password-reset email verification. */
export const OTP_PURPOSE_PASSWORD_RESET = 'password_reset';

/** API-facing OTP purpose values (mapped to Redis purpose strings). */
export const OTP_PURPOSE_API_VALUES = [
  'REGISTRATION',
  'PASSWORD_RESET',
] as const;

export type OtpPurposeApi = (typeof OTP_PURPOSE_API_VALUES)[number];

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
