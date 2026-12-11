import { createHash, randomBytes } from 'node:crypto';
import { SESSION_TOKEN_BYTES } from '../../constants/session.constants';

/**
 * Creates a cryptographically secure opaque session token.
 * Return value is for the client only — never persist or log it.
 */
export function generateSessionToken(
  random: (size: number) => Buffer = randomBytes,
): string {
  return random(SESSION_TOKEN_BYTES).toString('base64url');
}

/** SHA-256 hex digest of a session token for database storage. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
