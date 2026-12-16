/** Stable source-type values for rate-limit policies. */
export const RateLimitSourceType = {
  IP: 'IP',
  BODY_FIELD: 'BODY_FIELD',
  AUTH_USER: 'AUTH_USER',
} as const;

/** Where the rate-limit bucket identity comes from. */
export type RateLimitKeySource =
  | { type: typeof RateLimitSourceType.IP }
  | { type: typeof RateLimitSourceType.BODY_FIELD; field: string }
  | { type: typeof RateLimitSourceType.AUTH_USER };

/** One independent sliding-window bucket for an endpoint. */
export interface RateLimitPolicy {
  /** Stable bucket name used in the Redis key (not a secret). */
  name: string;
  source: RateLimitKeySource;
  /** Maximum requests allowed inside the window. */
  limit: number;
  /** Sliding window length in seconds. */
  windowSeconds: number;
}

/** Metadata stored by `@RateLimit()`. */
export interface RateLimitOptions {
  policies: RateLimitPolicy[];
}

/** One resolved bucket ready for Redis evaluation. */
export interface RateLimitBucket {
  name: string;
  /** Normalized plaintext identity — never logged; hashed before Redis. */
  identity: string;
  limit: number;
  windowSeconds: number;
}

/** Outcome of a multi-bucket rate-limit check. */
export type RateLimitDecision =
  { allowed: true } | { allowed: false; retryAfterSeconds: number };
