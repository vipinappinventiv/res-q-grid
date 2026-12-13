import { createHash, randomBytes } from 'node:crypto';
import {
  PASSWORD_RESET_TOKEN_BYTES,
  PASSWORD_RESET_TOKEN_KEY_PREFIX,
} from '../../constants/password-reset.constants';

/**
 * Creates a cryptographically secure opaque password-reset token.
 * Return value is for the client only — never persist or log it.
 */
export function generatePasswordResetToken(
  random: (size: number) => Buffer = randomBytes,
): string {
  return random(PASSWORD_RESET_TOKEN_BYTES).toString('base64url');
}

/** SHA-256 hex digest of a password-reset token for Redis storage. */
export function hashPasswordResetToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Builds the Redis key for a hashed password-reset token. */
export function passwordResetTokenRedisKey(tokenHash: string): string {
  return `${PASSWORD_RESET_TOKEN_KEY_PREFIX}:${tokenHash}`;
}
