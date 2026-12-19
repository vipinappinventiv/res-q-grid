import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  hashOtp,
  hashPasswordResetToken,
  hashRateLimitIdentity,
} from './redis.hash';

const otpSecret = 'test-only-otp-hash-secret-32chars!';
const rateLimitHashSecret = 'test-only-rate-limit-hash-secret!!';

describe('redis.hash', () => {
  it('hashes an OTP with HMAC-SHA256 hex', () => {
    expect(hashOtp('004281', otpSecret)).toBe(
      createHmac('sha256', otpSecret).update('004281', 'utf8').digest('hex'),
    );
    expect(hashOtp('004281', otpSecret)).not.toBe('004281');
  });

  it('hashes a rate-limit identity with HMAC-SHA256 hex', () => {
    expect(hashRateLimitIdentity('user@example.com', rateLimitHashSecret)).toBe(
      createHmac('sha256', rateLimitHashSecret)
        .update('user@example.com', 'utf8')
        .digest('hex'),
    );
    expect(hashRateLimitIdentity('abc', rateLimitHashSecret)).toBe(
      hashRateLimitIdentity('abc', rateLimitHashSecret),
    );
  });

  it('hashes a password-reset token with SHA-256 hex and no HMAC secret', () => {
    expect(hashPasswordResetToken('opaque-reset-token')).toBe(
      createHash('sha256').update('opaque-reset-token', 'utf8').digest('hex'),
    );
    expect(hashPasswordResetToken('opaque-reset-token')).toMatch(
      /^[a-f0-9]{64}$/,
    );
  });

  it('depends only on node:crypto', () => {
    const source = readFileSync(join(__dirname, 'redis.hash.ts'), 'utf8');

    expect(source).toMatch(/from 'node:crypto'/);
    expect(source).not.toMatch(/from ['"](?!node:crypto)/);
    expect(source).not.toMatch(
      /ConfigService|OTP_HASH_SECRET|RATE_LIMIT_HASH_SECRET/,
    );
  });
});
