import { createHmac } from 'node:crypto';
import {
  generateOtp,
  hashOtp,
  OTP_LENGTH,
  otpRedisKey,
  otpResendCooldownKey,
} from './otp';

describe('generateOtp', () => {
  it('always returns a string', () => {
    for (let i = 0; i < 20; i += 1) {
      expect(typeof generateOtp()).toBe('string');
    }
  });

  it('always contains exactly 6 digits', () => {
    for (let i = 0; i < 50; i += 1) {
      const otp = generateOtp();
      expect(otp).toHaveLength(OTP_LENGTH);
      expect(otp).toMatch(/^\d{6}$/);
    }
  });

  it('preserves leading zeros', () => {
    expect(generateOtp(() => 4281)).toBe('004281');
    expect(generateOtp(() => 0)).toBe('000000');
    expect(generateOtp(() => 42)).toBe('000042');
  });
});

describe('hashOtp', () => {
  const secret = 'test-only-otp-hash-secret-32chars!';

  it('returns the HMAC-SHA256 hex digest', () => {
    expect(hashOtp('004281', secret)).toBe(
      createHmac('sha256', secret).update('004281', 'utf8').digest('hex'),
    );
  });

  it('does not equal the plaintext OTP', () => {
    expect(hashOtp('004281', secret)).not.toBe('004281');
  });
});

describe('otpRedisKey', () => {
  it('builds a namespaced key from purpose and user id', () => {
    expect(otpRedisKey('user-42', 'registration')).toBe(
      'otp:registration:user-42',
    );
    expect(otpRedisKey('user-42', 'password_reset')).toBe(
      'otp:password_reset:user-42',
    );
  });
});

describe('otpResendCooldownKey', () => {
  it('builds a namespaced cooldown key from purpose and user id', () => {
    expect(otpResendCooldownKey('user-42', 'registration')).toBe(
      'otp:resend-cooldown:registration:user-42',
    );
    expect(otpResendCooldownKey('user-42', 'password_reset')).toBe(
      'otp:resend-cooldown:password_reset:user-42',
    );
  });
});
