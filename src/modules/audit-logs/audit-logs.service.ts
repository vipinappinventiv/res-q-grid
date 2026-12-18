import { Injectable } from '@nestjs/common';
import {
  auditActionEnum,
  auditLogs,
  auditResourceTypeEnum,
} from '../../database/schema';
import type { Database } from '../../database/database.service';

export type AuditAction = (typeof auditActionEnum.enumValues)[number];
export type AuditResourceType =
  (typeof auditResourceTypeEnum.enumValues)[number];

/** JSON-compatible snapshot / metadata payload for audit_logs jsonb columns. */
export type AuditJsonPayload = Record<string, unknown>;

/**
 * Drizzle transaction handle from `Database.transaction`.
 * Callers must pass the same `tx` used for the business write.
 */
export type AuditLogTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];

/**
 * Insert payload for append-only audit rows.
 * Callers must not supply id or createdAt — the database assigns them.
 */
export interface RecordAuditLogInput {
  actorUserId: string;
  action: AuditAction;
  resourceType: AuditResourceType;
  resourceId: string;
  beforeState?: AuditJsonPayload | null;
  afterState?: AuditJsonPayload | null;
  metadata?: AuditJsonPayload | null;
  requestId?: string | null;
}

@Injectable()
export class AuditLogsService {
  /**
   * Inserts one audit_logs row inside the caller's transaction.
   * Does not open a nested transaction. Errors propagate for rollback.
   */
  async record(
    tx: AuditLogTransaction,
    input: RecordAuditLogInput,
  ): Promise<void> {
    await tx.insert(auditLogs).values({
      actorUserId: input.actorUserId,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      beforeState: input.beforeState ?? null,
      afterState: input.afterState ?? null,
      metadata: input.metadata ?? null,
      requestId: input.requestId ?? null,
    });
  }
}
