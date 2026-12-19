import { createHash, createHmac } from 'node:crypto';

/** HMAC-SHA256 hex digest of an OTP using the dedicated OTP hash secret. */
export function hashOtp(otp: string, secret: string): string {
  return createHmac('sha256', secret).update(otp, 'utf8').digest('hex');
}

/** HMAC-SHA256 hex of a normalized identity. Never log the result. */
export function hashRateLimitIdentity(
  identity: string,
  secret: string,
): string {
  return createHmac('sha256', secret).update(identity, 'utf8').digest('hex');
}

/** SHA-256 hex digest of a password-reset token for Redis storage. */
export function hashPasswordResetToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
