/** Default page size for Super Admin audit log list. */
export const ADMIN_AUDIT_LOGS_DEFAULT_PAGE_SIZE = 20;

/** Maximum page size for Super Admin audit log list. */
export const ADMIN_AUDIT_LOGS_MAX_PAGE_SIZE = 50;

/** Opaque admin-audit-logs cursor lifetime. */
export const ADMIN_AUDIT_LOGS_CURSOR_TTL_SECONDS = 30 * 60;

/** Purpose prefix bound into admin-audit-logs cursor HMAC messages. */
export const ADMIN_AUDIT_LOGS_CURSOR_HMAC_PURPOSE = 'admin-audit-logs-cursor';

/** Cursor payload version. */
export const ADMIN_AUDIT_LOGS_CURSOR_VERSION = 1;
