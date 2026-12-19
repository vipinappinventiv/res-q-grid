import {
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
  PASSWORD_RESET_TOKEN_TTL_SECONDS,
  RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
  RATE_LIMIT_WINDOW_15_MINUTES_SECONDS,
} from './redis.ttl';

describe('redis.ttl', () => {
  it('keeps the five existing Redis TTL values unchanged', () => {
    expect(OTP_TTL_SECONDS).toBe(60);
    expect(OTP_RESEND_COOLDOWN_SECONDS).toBe(60);
    expect(PASSWORD_RESET_TOKEN_TTL_SECONDS).toBe(600);
    expect(RATE_LIMIT_WINDOW_15_MINUTES_SECONDS).toBe(900);
    expect(RATE_LIMIT_WINDOW_1_HOUR_SECONDS).toBe(3600);
  });
});
