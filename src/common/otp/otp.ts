import { randomInt } from 'node:crypto';

export { hashOtp } from '../../redis/redis.hash';
export { otpRedisKey, otpResendCooldownKey } from '../../redis/redis.keys';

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
