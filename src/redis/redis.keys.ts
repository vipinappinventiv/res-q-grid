import { RATE_LIMIT_KEY_PREFIX } from '../common/rate-limit/rate-limit.constants';
import {
  OTP_KEY_PREFIX,
  OTP_RESEND_COOLDOWN_KEY_PREFIX,
} from '../constants/otp.constants';
import { PASSWORD_RESET_TOKEN_KEY_PREFIX } from '../constants/password-reset.constants';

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
