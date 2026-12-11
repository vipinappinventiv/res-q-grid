import { createHash } from 'node:crypto';
import { SESSION_TOKEN_BYTES } from '../../constants/session.constants';
import { generateSessionToken, hashSessionToken } from './session-token';

describe('generateSessionToken', () => {
  it('returns a base64url string from the random bytes', () => {
    const bytes = Buffer.alloc(SESSION_TOKEN_BYTES, 7);
    expect(generateSessionToken(() => bytes)).toBe(bytes.toString('base64url'));
  });

  it('does not equal the raw buffer hex', () => {
    const token = generateSessionToken();
    expect(token).not.toMatch(/^[0-9a-f]+$/i);
    expect(token.length).toBeGreaterThan(0);
  });
});

describe('hashSessionToken', () => {
  it('returns the SHA-256 hex digest and never the plaintext', () => {
    const token = 'opaque-session-token';
    expect(hashSessionToken(token)).toBe(
      createHash('sha256').update(token, 'utf8').digest('hex'),
    );
    expect(hashSessionToken(token)).not.toBe(token);
  });
});
