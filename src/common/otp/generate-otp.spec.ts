import { generateOtp, OTP_LENGTH } from './generate-otp';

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
