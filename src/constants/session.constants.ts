/** Default opaque session lifetime when SESSION_TTL_SECONDS is unset. */
export const SESSION_TTL_SECONDS_DEFAULT = 30 * 24 * 60 * 60;

/** Minimum allowed SESSION_TTL_SECONDS. */
export const SESSION_TTL_SECONDS_MIN = 60;

/** Opaque session token byte length before encoding. */
export const SESSION_TOKEN_BYTES = 32;
