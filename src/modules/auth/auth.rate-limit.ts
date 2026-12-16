import { RATE_LIMIT_WINDOW_15_MINUTES_SECONDS } from '../../common/rate-limit/rate-limit.constants';
import {
  RateLimitSourceType,
  type RateLimitOptions,
} from '../../common/rate-limit/rate-limit.types';

/** Rate-limit policies for POST /auth/register. */
export const REGISTER_RATE_LIMIT: RateLimitOptions = {
  policies: [
    {
      name: 'register-ip',
      source: { type: RateLimitSourceType.IP },
      limit: 5,
      windowSeconds: RATE_LIMIT_WINDOW_15_MINUTES_SECONDS,
    },
    {
      name: 'register-email',
      source: { type: RateLimitSourceType.BODY_FIELD, field: 'email' },
      limit: 3,
      windowSeconds: RATE_LIMIT_WINDOW_15_MINUTES_SECONDS,
    },
    {
      name: 'register-phone',
      source: { type: RateLimitSourceType.BODY_FIELD, field: 'phone' },
      limit: 3,
      windowSeconds: RATE_LIMIT_WINDOW_15_MINUTES_SECONDS,
    },
  ],
};

/** Rate-limit policies for POST /auth/login. */
export const LOGIN_RATE_LIMIT: RateLimitOptions = {
  policies: [
    {
      name: 'login-ip',
      source: { type: RateLimitSourceType.IP },
      limit: 10,
      windowSeconds: RATE_LIMIT_WINDOW_15_MINUTES_SECONDS,
    },
    {
      name: 'login-identifier',
      source: { type: RateLimitSourceType.BODY_FIELD, field: 'identifier' },
      limit: 5,
      windowSeconds: RATE_LIMIT_WINDOW_15_MINUTES_SECONDS,
    },
  ],
};
