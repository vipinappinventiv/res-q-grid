import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, gte, lte, lt, or, type SQL } from 'drizzle-orm';
import type { AppConfig } from '../../../config/env.validation';
import {
  ADMIN_AUDIT_LOGS_DEFAULT_PAGE_SIZE,
  ADMIN_AUDIT_LOGS_MAX_PAGE_SIZE,
} from '../../../constants/admin-audit-logs.constants';
import { DatabaseService } from '../../../database/database.service';
import { auditLogs, users } from '../../../database/schema';
import type {
  AuditAction,
  AuditResourceType,
} from '../../audit-logs/audit-logs.service';
import type {
  AdminAuditLogActionFilter,
  AdminAuditLogResourceTypeFilter,
} from '../dto/list-admin-audit-logs-query.dto';
import {
  decodeAdminAuditLogsCursor,
  encodeAdminAuditLogsCursor,
  type AdminAuditLogsCursorScope,
} from './admin-audit-logs-cursor';
import {
  sanitizeAuditMetadata,
  sanitizeAuditState,
} from './admin-audit-logs-sanitize';

export interface AdminAuditLogActor {
  id: string;
  fullName: string;
  email: string;
  platformRole: 'USER' | 'SUPER_ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
}

export interface AdminAuditLogListItem {
  id: string;
  action: AuditAction;
  resourceType: AuditResourceType;
  resourceId: string;
  createdAt: Date;
  requestId: string | null;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  actor: AdminAuditLogActor;
}

export interface AdminAuditLogsListResult {
  items: AdminAuditLogListItem[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

const adminAuditLogSelect = {
  id: auditLogs.id,
  action: auditLogs.action,
  resourceType: auditLogs.resourceType,
  resourceId: auditLogs.resourceId,
  createdAt: auditLogs.createdAt,
  requestId: auditLogs.requestId,
  beforeState: auditLogs.beforeState,
  afterState: auditLogs.afterState,
  metadata: auditLogs.metadata,
  actorId: users.id,
  actorFullName: users.fullName,
  actorEmail: users.email,
  actorPlatformRole: users.platformRole,
  actorStatus: users.status,
} as const;

@Injectable()
export class AdminAuditLogsService {
  private readonly cursorHmacSecret: string;

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.cursorHmacSecret = config.get('SEARCH_CURSOR_HMAC_SECRET', {
      infer: true,
    });
  }

  async listAuditLogs(query: {
    action?: AdminAuditLogActionFilter;
    resourceType?: AdminAuditLogResourceTypeFilter;
    resourceId?: string;
    actorUserId?: string;
    createdFrom?: string;
    createdTo?: string;
    limit?: number;
    cursor?: string;
  }): Promise<AdminAuditLogsListResult> {
    const limit = resolvePageSize(query.limit);
    //Cursor scope ka matlab hai: cursor kis filter combination ke liye bana tha.
    //Next page request mein wahi filters hone chahiye.
    const scope: AdminAuditLogsCursorScope = {
      action: query.action ?? null,
      resourceType: query.resourceType ?? null,
      resourceId: query.resourceId ?? null,
      actorUserId: query.actorUserId ?? null,
      createdFrom: query.createdFrom ?? null,
      createdTo: query.createdTo ?? null,
    };
    const cursor = query.cursor
      ? decodeAdminAuditLogsCursor({
          cursor: query.cursor,
          scope,
          hmacSecret: this.cursorHmacSecret,
        })
      : null;

    const filters: SQL[] = [];
    if (query.action !== undefined) {
      filters.push(eq(auditLogs.action, query.action));
    }
    if (query.resourceType !== undefined) {
      filters.push(eq(auditLogs.resourceType, query.resourceType));
    }
    if (query.resourceId !== undefined) {
      filters.push(eq(auditLogs.resourceId, query.resourceId));
    }
    if (query.actorUserId !== undefined) {
      filters.push(eq(auditLogs.actorUserId, query.actorUserId));
    }
    if (query.createdFrom !== undefined) {
      filters.push(gte(auditLogs.createdAt, new Date(query.createdFrom)));
    }
    if (query.createdTo !== undefined) {
      filters.push(lte(auditLogs.createdAt, new Date(query.createdTo)));
    }
    if (cursor !== null) {
      filters.push(
        or(
          lt(auditLogs.createdAt, cursor.createdAt),
          and(
            eq(auditLogs.createdAt, cursor.createdAt),
            lt(auditLogs.id, cursor.id),
          ),
        )!,
      );
    }

    const rows = await this.database.db
      .select(adminAuditLogSelect)
      .from(auditLogs)
      .innerJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(filters.length > 0 ? and(...filters) : undefined)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
      items: pageRows.map(toAdminAuditLogListItem),
      pagination: {
        limit,
        hasMore,
        nextCursor:
          hasMore && last
            ? encodeAdminAuditLogsCursor({
                scope,
                createdAt: last.createdAt,
                id: last.id,
                hmacSecret: this.cursorHmacSecret,
              })
            : null,
      },
    };
  }
}

function toAdminAuditLogListItem(row: {
  id: string;
  action: AuditAction;
  resourceType: AuditResourceType;
  resourceId: string;
  createdAt: Date;
  requestId: string | null;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  actorId: string;
  actorFullName: string;
  actorEmail: string;
  actorPlatformRole: AdminAuditLogActor['platformRole'];
  actorStatus: AdminAuditLogActor['status'];
}): AdminAuditLogListItem {
  return {
    id: row.id,
    action: row.action,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    createdAt: row.createdAt,
    requestId: row.requestId,
    beforeState: sanitizeAuditState(row.beforeState),
    afterState: sanitizeAuditState(row.afterState),
    metadata: sanitizeAuditMetadata(row.metadata),
    actor: {
      id: row.actorId,
      fullName: row.actorFullName,
      email: row.actorEmail,
      platformRole: row.actorPlatformRole,
      status: row.actorStatus,
    },
  };
}

function resolvePageSize(limit: number | undefined): number {
  if (limit === undefined || !Number.isInteger(limit) || limit < 1) {
    return ADMIN_AUDIT_LOGS_DEFAULT_PAGE_SIZE;
  }
  return Math.min(limit, ADMIN_AUDIT_LOGS_MAX_PAGE_SIZE);
}
