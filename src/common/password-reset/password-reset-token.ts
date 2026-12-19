import { randomBytes } from 'node:crypto';
import { PASSWORD_RESET_TOKEN_BYTES } from '../../constants/password-reset.constants';

export { hashPasswordResetToken } from '../../redis/redis.hash';
export { passwordResetTokenRedisKey } from '../../redis/redis.keys';

/**
 * Creates a cryptographically secure opaque password-reset token.
 * Return value is for the client only — never persist or log it.
 */
export function generatePasswordResetToken(
  random: (size: number) => Buffer = randomBytes,
): string {
  return random(PASSWORD_RESET_TOKEN_BYTES).toString('base64url');
}
