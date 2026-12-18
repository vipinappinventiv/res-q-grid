/** Default page size for Super Admin organization list. */
export const ADMIN_ORGANIZATIONS_DEFAULT_PAGE_SIZE = 20;

/** Maximum page size for Super Admin organization list. */
export const ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE = 50;

/** Maximum length for the optional `q` search string. */
export const ADMIN_ORGANIZATIONS_QUERY_MAX_LENGTH = 100;

/** Opaque admin-organizations cursor lifetime. */
export const ADMIN_ORGANIZATIONS_CURSOR_TTL_SECONDS = 30 * 60;

/** Purpose prefix bound into admin-organizations cursor HMAC messages. */
export const ADMIN_ORGANIZATIONS_CURSOR_HMAC_PURPOSE =
  'admin-organizations-cursor';

/** Cursor payload version. */
export const ADMIN_ORGANIZATIONS_CURSOR_VERSION = 1;
