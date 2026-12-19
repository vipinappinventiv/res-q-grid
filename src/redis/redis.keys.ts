/** Redis key namespace: otp:{purpose}:{userId} */
const OTP_KEY_PREFIX = 'otp';

/** Redis key namespace: otp:resend-cooldown:{purpose}:{userId} */
const OTP_RESEND_COOLDOWN_KEY_PREFIX = 'otp:resend-cooldown';

/** Redis key namespace: password-reset:{tokenHash} */
const PASSWORD_RESET_TOKEN_KEY_PREFIX = 'password-reset';

/** Redis key namespace: rate-limit:{policyName}:{identityHmac} */
const RATE_LIMIT_KEY_PREFIX = 'rate-limit';

/** Builds the Redis key for a user OTP of a given purpose. */
export function otpRedisKey(userId: string, purpose: string): string {
  return `${OTP_KEY_PREFIX}:${purpose}:${userId}`;
}

/** Builds the Redis key for the shared OTP resend cooldown. */
export function otpResendCooldownKey(userId: string, purpose: string): string {
  return `${OTP_RESEND_COOLDOWN_KEY_PREFIX}:${purpose}:${userId}`;
}

/** Builds the Redis key for a hashed password-reset token. */
export function passwordResetTokenRedisKey(tokenHash: string): string {
  return `${PASSWORD_RESET_TOKEN_KEY_PREFIX}:${tokenHash}`;
}

/** Builds `rate-limit:{policyName}:{identityHmac}`. */
export function rateLimitRedisKey(
  policyName: string,
  identityHmac: string,
): string {
  return `${RATE_LIMIT_KEY_PREFIX}:${policyName}:${identityHmac}`;
}
