import { SetMetadata } from '@nestjs/common';
import { RATE_LIMIT_METADATA_KEY } from './rate-limit.constants';
import type { RateLimitOptions } from './rate-limit.types';
import { assertValidRateLimitOptions } from './rate-limit.utils';

/**
 * Attaches one or more independent rate-limit buckets to a route handler.
 * Pair with `RateLimitGuard` on the same route (not registered globally yet).
 */
export function RateLimit(options: RateLimitOptions): MethodDecorator {
  assertValidRateLimitOptions(options);
  return SetMetadata(RATE_LIMIT_METADATA_KEY, options);
}
