/**
 * Organization search foundation defaults.
 * Rings and page sizes are server-side only — not client radius filters.
 */

/** Progressive geographic rings in meters (10 / 25 / 50 / 100 km). */
export const ORGANIZATION_SEARCH_GEO_RING_METERS = [
  10_000, 25_000, 50_000, 100_000,
] as const;

/** Outer geographic bound for nearby / soft-geo retrieval (= last ring). */
export const ORGANIZATION_SEARCH_GEO_MAX_RING_METERS =
  ORGANIZATION_SEARCH_GEO_RING_METERS[
    ORGANIZATION_SEARCH_GEO_RING_METERS.length - 1
  ];

/**
 * Ranking formula / cursor schema version.
 * v2: fuzzy name uses PostgreSQL pg_trgm `similarity()` (SQL authority),
 * not application Dice bigrams.
 * Bump when weights or score composition change in a breaking way.
 */
export const ORGANIZATION_SEARCH_RANKING_VERSION = 2;

/** Opaque search cursor lifetime. */
export const ORGANIZATION_SEARCH_CURSOR_TTL_SECONDS = 30 * 60;

/** Lat/lng rounding for intent hashing and cursor consistency. */
export const ORGANIZATION_SEARCH_COORDINATE_DECIMAL_PLACES = 5;

/** Default page size when the client omits limit. */
export const ORGANIZATION_SEARCH_DEFAULT_PAGE_SIZE = 20;

/** Maximum page size the API will accept. */
export const ORGANIZATION_SEARCH_MAX_PAGE_SIZE = 50;

/** Maximum length of the optional `q` query string after trim. */
export const ORGANIZATION_SEARCH_QUERY_MAX_LENGTH = 200;

/** Maximum length of an opaque search cursor string. */
export const ORGANIZATION_SEARCH_CURSOR_MAX_LENGTH = 2048;

/**
 * Soft monitoring threshold for candidates examined per request.
 * Not a hard result-universe cap — metrics/alerts only.
 */
export const ORGANIZATION_SEARCH_CANDIDATE_MONITOR_THRESHOLD = 200;

/** Minimum HMAC secret length for search cursor signing. */
export const ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH = 32;

/** Purpose prefix bound into cursor HMAC messages. */
export const ORGANIZATION_SEARCH_CURSOR_HMAC_PURPOSE =
  'organization-search-cursor';
