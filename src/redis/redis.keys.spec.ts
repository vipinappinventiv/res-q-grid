import { hashPasswordResetToken, hashRateLimitIdentity } from './redis.hash';
import {
  otpRedisKey,
  otpResendCooldownKey,
  passwordResetTokenRedisKey,
  rateLimitRedisKey,
} from './redis.keys';

describe('redis.keys', () => {
  it('builds the existing OTP key format', () => {
    expect(otpRedisKey('user-42', 'registration')).toBe(
      'otp:registration:user-42',
    );
    expect(otpRedisKey('user-42', 'password_reset')).toBe(
      'otp:password_reset:user-42',
    );
  });

  it('builds the existing OTP resend cooldown key format', () => {
    expect(otpResendCooldownKey('user-42', 'registration')).toBe(
      'otp:resend-cooldown:registration:user-42',
    );
    expect(otpResendCooldownKey('user-42', 'password_reset')).toBe(
      'otp:resend-cooldown:password_reset:user-42',
    );
  });

  it('builds the existing password-reset token key format', () => {
    const tokenHash = hashPasswordResetToken('opaque-reset-token');

    expect(passwordResetTokenRedisKey(tokenHash)).toBe(
      `password-reset:${tokenHash}`,
    );
  });

  it('builds the existing rate-limit key format', () => {
    const hmac = hashRateLimitIdentity(
      'user@example.com',
      'test-only-rate-limit-hash-secret!!',
    );

    expect(rateLimitRedisKey('login-identifier', hmac)).toBe(
      `rate-limit:login-identifier:${hmac}`,
    );
  });
});
