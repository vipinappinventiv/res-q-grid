/** Default page size for organization member list endpoints. */
export const ORGANIZATION_MEMBERS_DEFAULT_PAGE_SIZE = 20;

/** Maximum page size for organization member list endpoints. */
export const ORGANIZATION_MEMBERS_MAX_PAGE_SIZE = 50;

/** Opaque organization-members cursor lifetime. */
export const ORGANIZATION_MEMBERS_CURSOR_TTL_SECONDS = 30 * 60;

/** Purpose prefix bound into organization-members cursor HMAC messages. */
export const ORGANIZATION_MEMBERS_CURSOR_HMAC_PURPOSE =
  'organization-members-cursor';

/** Cursor payload version. */
export const ORGANIZATION_MEMBERS_CURSOR_VERSION = 1;
