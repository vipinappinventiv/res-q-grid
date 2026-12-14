/**
 * PostgreSQL transaction-scoped advisory lock for Super Admin bootstrap.
 *
 * `pg_advisory_xact_lock(classId, objectId)` serializes concurrent CLI runs.
 * These integers are fixed and documented — do not reuse for other features.
 */
export const SUPER_ADMIN_BOOTSTRAP_LOCK_CLASS_ID = 872_014_501;
export const SUPER_ADMIN_BOOTSTRAP_LOCK_OBJECT_ID = 1;

export const SUPER_ADMIN_ALREADY_EXISTS_MESSAGE =
  'Super Admin already exists. Bootstrap cancelled.';

export const SUPER_ADMIN_EMAIL_TAKEN_MESSAGE =
  'Email is already registered. Bootstrap cancelled without modifying the existing account.';

export const SUPER_ADMIN_UNIQUE_VIOLATION_MESSAGE =
  'Bootstrap failed due to a unique constraint conflict. No Super Admin was created.';

export const SUPER_ADMIN_CREATED_MESSAGE = 'Super Admin created successfully.';

export const SUPER_ADMIN_UNEXPECTED_FAILURE_MESSAGE =
  'Super Admin bootstrap failed due to an unexpected error. Check configuration and database connectivity, then retry.';

export const SUPER_ADMIN_SHUTDOWN_FAILURE_MESSAGE =
  'Failed to close the Super Admin bootstrap application context cleanly.';

export const SUPER_ADMIN_UNSUPPORTED_NODE_ENV_MESSAGE =
  'NODE_ENV must be development, qa, or production.';

export const ADMIN_BOOTSTRAP_PASSWORD_MIN_LENGTH = 8;
export const ADMIN_BOOTSTRAP_PASSWORD_MAX_LENGTH = 128;

export const ADMIN_BOOTSTRAP_EXIT_SUCCESS = 0;
export const ADMIN_BOOTSTRAP_EXIT_FAILURE = 1;
export const ADMIN_BOOTSTRAP_EXIT_CANCELLED = 2;
export const ADMIN_BOOTSTRAP_EXIT_VALIDATION = 3;

export const ADMIN_BOOTSTRAP_NODE_ENVS = [
  'development',
  'qa',
  'production',
] as const;

export type AdminBootstrapNodeEnv = (typeof ADMIN_BOOTSTRAP_NODE_ENVS)[number];
