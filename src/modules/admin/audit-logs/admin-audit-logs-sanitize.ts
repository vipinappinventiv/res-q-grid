/**
 * Allowlisted audit snapshot/metadata keys currently written by the application.
 * Unknown or nested values are dropped so listing never echoes arbitrary JSONB.
 */
export const ADMIN_AUDIT_LOG_STATE_KEYS = [
  'status',
  'role',
  'assignedRole',
  'approvedAt',
  'approvedByUserId',
] as const;

export const ADMIN_AUDIT_LOG_METADATA_KEYS = ['organizationId'] as const;

const STATE_KEY_SET: ReadonlySet<string> = new Set(ADMIN_AUDIT_LOG_STATE_KEYS);
const METADATA_KEY_SET: ReadonlySet<string> = new Set(
  ADMIN_AUDIT_LOG_METADATA_KEYS,
);

export function sanitizeAuditState(
  value: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  return sanitizeAuditJson(value, STATE_KEY_SET);
}

export function sanitizeAuditMetadata(
  value: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  return sanitizeAuditJson(value, METADATA_KEY_SET);
}

function sanitizeAuditJson(
  value: Record<string, unknown> | null | undefined,
  allowedKeys: ReadonlySet<string>,
): Record<string, unknown> | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const sanitized: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      continue;
    }
    const field = value[key];
    if (isSafeScalar(field)) {
      sanitized[key] = field;
    }
  }
  return sanitized;
}

function isSafeScalar(value: unknown): boolean {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  );
}
