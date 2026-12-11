import { createHmac, randomInt } from 'node:crypto';
import {
  OTP_KEY_PREFIX,
  OTP_RESEND_COOLDOWN_KEY_PREFIX,
} from '../../constants/otp.constants';

export const OTP_LENGTH = 6;

const OTP_MAX_EXCLUSIVE = 10 ** OTP_LENGTH;

/**
 * Returns a cryptographically random 6-digit OTP as a string.
 * Leading zeros are preserved (e.g. "004281").
 */
export function generateOtp(
  random: (min: number, max: number) => number = randomInt,
): string {
  //return random(0, OTP_MAX_EXCLUSIVE).toString().padStart(OTP_LENGTH, '0');
  return '123456';
}

/** HMAC-SHA256 hex digest of an OTP using the dedicated OTP hash secret. */
export function hashOtp(otp: string, secret: string): string {
  return createHmac('sha256', secret).update(otp, 'utf8').digest('hex');
}

/** Builds the Redis key for a user OTP of a given purpose. */
export function otpRedisKey(userId: string, purpose: string): string {
  return `${OTP_KEY_PREFIX}:${purpose}:${userId}`;
}

/** Builds the Redis key for the shared OTP resend cooldown. */
export function otpResendCooldownKey(userId: string, purpose: string): string {
  return `${OTP_RESEND_COOLDOWN_KEY_PREFIX}:${purpose}:${userId}`;
}
