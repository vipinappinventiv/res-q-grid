import {
  RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
  RATE_LIMIT_WINDOW_15_MINUTES_SECONDS,
} from '../../common/rate-limit/rate-limit.constants';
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

/** Rate-limit policies for GET /organizations/search. */
export const SEARCH_ORGANIZATIONS_RATE_LIMIT: RateLimitOptions = {
  policies: [
    {
      name: 'search-organizations-user',
      source: { type: RateLimitSourceType.AUTH_USER },
      limit: 60,
      windowSeconds: RATE_LIMIT_WINDOW_15_MINUTES_SECONDS,
    },
    {
      name: 'search-organizations-ip',
      source: { type: RateLimitSourceType.IP },
      limit: 120,
      windowSeconds: RATE_LIMIT_WINDOW_15_MINUTES_SECONDS,
    },
  ],
};

/** Rate-limit policies for POST /organizations/:organizationId/join-requests. */
export const SUBMIT_JOIN_REQUEST_RATE_LIMIT: RateLimitOptions = {
  policies: [
    {
      name: 'submit-join-request-user',
      source: { type: RateLimitSourceType.AUTH_USER },
      limit: 20,
      windowSeconds: RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
    },
    {
      name: 'submit-join-request-ip',
      source: { type: RateLimitSourceType.IP },
      limit: 40,
      windowSeconds: RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
    },
  ],
};

/** Rate-limit policies for POST .../join-requests/:requestId/decide. */
export const DECIDE_JOIN_REQUEST_RATE_LIMIT: RateLimitOptions = {
  policies: [
    {
      name: 'decide-join-request-user',
      source: { type: RateLimitSourceType.AUTH_USER },
      limit: 60,
      windowSeconds: RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
    },
    {
      name: 'decide-join-request-ip',
      source: { type: RateLimitSourceType.IP },
      limit: 120,
      windowSeconds: RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
    },
  ],
};

/** Rate-limit policies for POST .../join-requests/:requestId/cancel. */
export const CANCEL_JOIN_REQUEST_RATE_LIMIT: RateLimitOptions = {
  policies: [
    {
      name: 'cancel-join-request-user',
      source: { type: RateLimitSourceType.AUTH_USER },
      limit: 30,
      windowSeconds: RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
    },
    {
      name: 'cancel-join-request-ip',
      source: { type: RateLimitSourceType.IP },
      limit: 60,
      windowSeconds: RATE_LIMIT_WINDOW_1_HOUR_SECONDS,
    },
  ],
};
