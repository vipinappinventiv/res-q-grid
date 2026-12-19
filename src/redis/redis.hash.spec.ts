import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashOtp } from '../common/otp/otp';
import { hashPasswordResetToken } from '../common/password-reset/password-reset-token';
import { hashRateLimitIdentity } from '../common/rate-limit/rate-limit.utils';
import {
  hashOtp as redisHashOtp,
  hashPasswordResetToken as redisHashPasswordResetToken,
  hashRateLimitIdentity as redisHashRateLimitIdentity,
} from './redis.hash';

const otpSecret = 'test-only-otp-hash-secret-32chars!';
const rateLimitHashSecret = 'test-only-rate-limit-hash-secret!!';

describe('redis.hash', () => {
  it('hashes an OTP with HMAC-SHA256 hex', () => {
    expect(redisHashOtp('004281', otpSecret)).toBe(
      createHmac('sha256', otpSecret).update('004281', 'utf8').digest('hex'),
    );
    expect(redisHashOtp('004281', otpSecret)).not.toBe('004281');
  });

  it('hashes a rate-limit identity with HMAC-SHA256 hex', () => {
    expect(
      redisHashRateLimitIdentity('user@example.com', rateLimitHashSecret),
    ).toBe(
      createHmac('sha256', rateLimitHashSecret)
        .update('user@example.com', 'utf8')
        .digest('hex'),
    );
    expect(redisHashRateLimitIdentity('abc', rateLimitHashSecret)).toBe(
      redisHashRateLimitIdentity('abc', rateLimitHashSecret),
    );
  });

  it('hashes a password-reset token with SHA-256 hex and no HMAC secret', () => {
    expect(redisHashPasswordResetToken('opaque-reset-token')).toBe(
      createHash('sha256').update('opaque-reset-token', 'utf8').digest('hex'),
    );
    expect(redisHashPasswordResetToken('opaque-reset-token')).toMatch(
      /^[a-f0-9]{64}$/,
    );
  });

  it('keeps feature hash helpers as re-exports of the Redis hashers', () => {
    expect(hashOtp).toBe(redisHashOtp);
    expect(hashRateLimitIdentity).toBe(redisHashRateLimitIdentity);
    expect(hashPasswordResetToken).toBe(redisHashPasswordResetToken);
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
