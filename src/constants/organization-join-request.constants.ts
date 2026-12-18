/**
 * PostgreSQL transaction-scoped advisory lock class for coordinating
 * join-request submit with ACTIVE membership creation for the same
 * (userId, organizationId) pair. Do not reuse for unrelated features.
 *
 * Object id is `hashtext(userId || ':' || organizationId)`.
 */
export const JOIN_REQUEST_MEMBERSHIP_LOCK_CLASS_ID = 872_014_502;

/** Optional join-request message / review note max length. */
export const ORGANIZATION_JOIN_REQUEST_MESSAGE_MAX_LENGTH = 500;

/** Default page size for join-request list endpoints. */
export const ORGANIZATION_JOIN_REQUEST_DEFAULT_PAGE_SIZE = 20;

/** Maximum page size for join-request list endpoints. */
export const ORGANIZATION_JOIN_REQUEST_MAX_PAGE_SIZE = 50;

/** Opaque join-request cursor lifetime. */
export const ORGANIZATION_JOIN_REQUEST_CURSOR_TTL_SECONDS = 30 * 60;

/** Purpose prefix bound into join-request cursor HMAC messages. */
export const ORGANIZATION_JOIN_REQUEST_CURSOR_HMAC_PURPOSE =
  'organization-join-request-cursor';

/** Cursor payload version. */
export const ORGANIZATION_JOIN_REQUEST_CURSOR_VERSION = 1;
