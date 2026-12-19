import { otpRedisKey, otpResendCooldownKey } from '../common/otp/otp';
import {
  hashPasswordResetToken,
  passwordResetTokenRedisKey,
} from '../common/password-reset/password-reset-token';
import {
  hashRateLimitIdentity,
  rateLimitRedisKey,
} from '../common/rate-limit/rate-limit.utils';
import {
  otpRedisKey as redisOtpRedisKey,
  otpResendCooldownKey as redisOtpResendCooldownKey,
  passwordResetTokenRedisKey as redisPasswordResetTokenRedisKey,
  rateLimitRedisKey as redisRateLimitRedisKey,
} from './redis.keys';

describe('redis.keys', () => {
  it('builds the existing OTP key format', () => {
    expect(redisOtpRedisKey('user-42', 'registration')).toBe(
      'otp:registration:user-42',
    );
    expect(redisOtpRedisKey('user-42', 'password_reset')).toBe(
      'otp:password_reset:user-42',
    );
  });

  it('builds the existing OTP resend cooldown key format', () => {
    expect(redisOtpResendCooldownKey('user-42', 'registration')).toBe(
      'otp:resend-cooldown:registration:user-42',
    );
    expect(redisOtpResendCooldownKey('user-42', 'password_reset')).toBe(
      'otp:resend-cooldown:password_reset:user-42',
    );
  });

  it('builds the existing password-reset token key format', () => {
    const tokenHash = hashPasswordResetToken('opaque-reset-token');

    expect(redisPasswordResetTokenRedisKey(tokenHash)).toBe(
      `password-reset:${tokenHash}`,
    );
  });

  it('builds the existing rate-limit key format', () => {
    const hmac = hashRateLimitIdentity(
      'user@example.com',
      'test-only-rate-limit-hash-secret!!',
    );

    expect(redisRateLimitRedisKey('login-identifier', hmac)).toBe(
      `rate-limit:login-identifier:${hmac}`,
    );
  });

  it('keeps feature key helpers as re-exports of the Redis builders', () => {
    expect(otpRedisKey).toBe(redisOtpRedisKey);
    expect(otpResendCooldownKey).toBe(redisOtpResendCooldownKey);
    expect(passwordResetTokenRedisKey).toBe(redisPasswordResetTokenRedisKey);
    expect(rateLimitRedisKey).toBe(redisRateLimitRedisKey);
  });
});
