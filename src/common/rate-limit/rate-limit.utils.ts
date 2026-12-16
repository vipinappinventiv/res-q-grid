import { createHmac } from 'node:crypto';
import { RATE_LIMIT_KEY_PREFIX } from './rate-limit.constants';
import {
  RateLimitSourceType,
  type RateLimitKeySource,
  type RateLimitOptions,
  type RateLimitPolicy,
} from './rate-limit.types';

const POLICY_NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const BODY_FIELD_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*$/;

/**
 * Normalizes an identity before HMAC.
 * Email-shaped values match auth email normalization (trim + lowercase).
 * Other values follow the same phone compacting as register/login DTOs
 * (strip separators, convert a leading 00 to +) so rate-limit buckets align
 * even though this guard runs before ValidationPipe transforms the body.
 */
export function normalizeRateLimitIdentity(value: string): string {
  const trimmed = value.trim();

  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }

  const compact = trimmed.replace(/[\s()-]/g, '');
  return compact.startsWith('00') ? `+${compact.slice(2)}` : compact;
}

/** HMAC-SHA256 hex of a normalized identity. Never log the result. */
export function hashRateLimitIdentity(
  identity: string,
  secret: string,
): string {
  return createHmac('sha256', secret).update(identity, 'utf8').digest('hex');
}

/** Builds `rate-limit:{policyName}:{identityHmac}`. */
export function rateLimitRedisKey(
  policyName: string,
  identityHmac: string,
): string {
  return `${RATE_LIMIT_KEY_PREFIX}:${policyName}:${identityHmac}`;
}

/** Validates decorator policy configuration; throws on invalid input. */
export function assertValidRateLimitOptions(options: RateLimitOptions): void {
  if (
    options === null ||
    typeof options !== 'object' ||
    !Array.isArray(options.policies) ||
    options.policies.length === 0
  ) {
    throw new Error('RateLimit requires a non-empty policies array');
  }

  const seen = new Set<string>();

  for (const policy of options.policies) {
    assertValidPolicy(policy, seen);
  }
}

function assertValidPolicy(policy: RateLimitPolicy, seen: Set<string>): void {
  if (policy === null || typeof policy !== 'object') {
    throw new Error('RateLimit policy must be an object');
  }

  if (
    typeof policy.name !== 'string' ||
    !POLICY_NAME_PATTERN.test(policy.name)
  ) {
    throw new Error(
      'RateLimit policy name must be 1-64 chars: letters, digits, _ or -',
    );
  }

  if (seen.has(policy.name)) {
    throw new Error(`RateLimit policy name "${policy.name}" is duplicated`);
  }

  seen.add(policy.name);

  if (
    !Number.isInteger(policy.limit) ||
    policy.limit < 1 ||
    !Number.isInteger(policy.windowSeconds) ||
    policy.windowSeconds < 1
  ) {
    throw new Error(
      `RateLimit policy "${policy.name}" requires limit and windowSeconds as integers >= 1`,
    );
  }

  assertValidSource(policy.name, policy.source);
}

function assertValidSource(
  policyName: string,
  source: RateLimitKeySource,
): void {
  if (source === null || typeof source !== 'object' || !('type' in source)) {
    throw new Error(`RateLimit policy "${policyName}" has an invalid source`);
  }

  if (
    source.type === RateLimitSourceType.IP ||
    source.type === RateLimitSourceType.AUTH_USER
  ) {
    return;
  }

  if (source.type === RateLimitSourceType.BODY_FIELD) {
    if (
      typeof source.field !== 'string' ||
      !BODY_FIELD_PATTERN.test(source.field)
    ) {
      throw new Error(
        `RateLimit policy "${policyName}" BODY_FIELD requires a simple field name`,
      );
    }

    return;
  }

  throw new Error(
    `RateLimit policy "${policyName}" source type must be IP, BODY_FIELD, or AUTH_USER`,
  );
}
