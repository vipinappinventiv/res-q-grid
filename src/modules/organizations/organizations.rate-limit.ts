import { RATE_LIMIT_WINDOW_1_HOUR_SECONDS } from '../../common/rate-limit/rate-limit.constants';
import {
  RateLimitSourceType,
  type RateLimitOptions,
} from '../../common/rate-limit/rate-limit.types';

/** Rate-limit policies for POST /organizations. */
export const CREATE_ORGANIZATION_RATE_LIMIT: RateLimitOptions = {
  policies: [
    {
      name: 'create-organization-user',
      source: { type: RateLimitSourceType.AUTH_USER },
      limit: 10,
      windowSeconds: RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
    },
    {
      name: 'create-organization-ip',
      source: { type: RateLimitSourceType.IP },
      limit: 20,
      windowSeconds: RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
    },
  ],
};

/** Rate-limit policies for POST /organizations/:organizationId/locations. */
export const CREATE_ORGANIZATION_LOCATION_RATE_LIMIT: RateLimitOptions = {
  policies: [
    {
      name: 'create-organization-location-user',
      source: { type: RateLimitSourceType.AUTH_USER },
      limit: 10,
      windowSeconds: RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
    },
    {
      name: 'create-organization-location-ip',
      source: { type: RateLimitSourceType.IP },
      limit: 20,
      windowSeconds: RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
    },
  ],
};
