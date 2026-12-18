/** Default page size for Super Admin user list. */
export const ADMIN_USERS_DEFAULT_PAGE_SIZE = 20;

/** Maximum page size for Super Admin user list. */
export const ADMIN_USERS_MAX_PAGE_SIZE = 50;

/** Maximum length for the optional `q` search string. */
export const ADMIN_USERS_QUERY_MAX_LENGTH = 100;

/** Opaque admin-users cursor lifetime. */
export const ADMIN_USERS_CURSOR_TTL_SECONDS = 30 * 60;

/** Purpose prefix bound into admin-users cursor HMAC messages. */
export const ADMIN_USERS_CURSOR_HMAC_PURPOSE = 'admin-users-cursor';

/** Cursor payload version. */
export const ADMIN_USERS_CURSOR_VERSION = 1;
