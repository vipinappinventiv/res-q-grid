import {
  RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
  RATE_LIMIT_WINDOW_15_MINUTES_SECONDS,
} from '../common/rate-limit/rate-limit.constants';
import {
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
} from '../constants/otp.constants';
import { PASSWORD_RESET_TOKEN_TTL_SECONDS } from '../constants/password-reset.constants';
import {
  OTP_RESEND_COOLDOWN_SECONDS as redisOtpResendCooldownSeconds,
  OTP_TTL_SECONDS as redisOtpTtlSeconds,
  PASSWORD_RESET_TOKEN_TTL_SECONDS as redisPasswordResetTokenTtlSeconds,
  RATE_LIMIT_WINDOW_1_HOUR_SECONDS as redisRateLimitWindow1HourSeconds,
  RATE_LIMIT_WINDOW_15_MINUTES_SECONDS as redisRateLimitWindow15MinutesSeconds,
} from './redis.ttl';

describe('redis.ttl', () => {
  it('keeps the five existing Redis TTL values unchanged', () => {
    expect(redisOtpTtlSeconds).toBe(60);
    expect(redisOtpResendCooldownSeconds).toBe(60);
    expect(redisPasswordResetTokenTtlSeconds).toBe(600);
    expect(redisRateLimitWindow15MinutesSeconds).toBe(900);
    expect(redisRateLimitWindow1HourSeconds).toBe(3600);
  });

  it('keeps feature constant files as re-exports of the Redis TTL values', () => {
    expect(OTP_TTL_SECONDS).toBe(redisOtpTtlSeconds);
    expect(OTP_RESEND_COOLDOWN_SECONDS).toBe(redisOtpResendCooldownSeconds);
    expect(PASSWORD_RESET_TOKEN_TTL_SECONDS).toBe(
      redisPasswordResetTokenTtlSeconds,
    );
    expect(RATE_LIMIT_WINDOW_15_MINUTES_SECONDS).toBe(
      redisRateLimitWindow15MinutesSeconds,
    );
    expect(RATE_LIMIT_WINDOW_1_HOUR_SECONDS).toBe(
      redisRateLimitWindow1HourSeconds,
    );
  });
});
