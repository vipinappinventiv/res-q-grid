import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, ilike, lt, or, type SQL } from 'drizzle-orm';
import type { AppConfig } from '../../../config/env.validation';
import {
  ADMIN_ORGANIZATIONS_DEFAULT_PAGE_SIZE,
  ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE,
} from '../../../constants/admin-organizations.constants';
import {
  ADMIN_ORGANIZATIONS_APPROVE_REJECTED_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_APPROVE_SUSPENDED_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_REJECT_ACTIVE_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_REJECT_ALREADY_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_REJECT_SUSPENDED_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_STATUS_PENDING_REACTIVATE_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_STATUS_PENDING_SUSPEND_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_STATUS_REJECTED_REACTIVATE_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_STATUS_REJECTED_SUSPEND_CONFLICT_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import { organizations } from '../../../database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import type {
  AdminOrganizationCapabilityFilter,
  AdminOrganizationStatusFilter,
  AdminOrganizationTypeFilter,
} from '../dto/list-admin-organizations-query.dto';
import type { AdminOrganizationStatusAction } from '../dto/update-admin-organization-status.dto';
import {
  decodeAdminOrganizationsCursor,
  encodeAdminOrganizationsCursor,
  type AdminOrganizationsCursorScope,
} from './admin-organizations-cursor';

export interface AdminOrganizationListItem {
  id: string;
  name: string;
  type: (typeof organizations.$inferSelect)['type'];
  capability: (typeof organizations.$inferSelect)['capability'];
  status: (typeof organizations.$inferSelect)['status'];
  registrationNumber: string | null;
  createdByUserId: string;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminOrganizationsListResult {
  items: AdminOrganizationListItem[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

/** Safe column projection for Super Admin organization list. */
const adminOrganizationSelect = {
  id: organizations.id,
  name: organizations.name,
  type: organizations.type,
  capability: organizations.capability,
  status: organizations.status,
  registrationNumber: organizations.registrationNumber,
  createdByUserId: organizations.createdByUserId,
  approvedAt: organizations.approvedAt,
  approvedByUserId: organizations.approvedByUserId,
  createdAt: organizations.createdAt,
  updatedAt: organizations.updatedAt,
} as const;

@Injectable()
export class AdminOrganizationsService {
  private readonly cursorHmacSecret: string;

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService<AppConfig, true>,
    private readonly auditLogs: AuditLogsService,
  ) {
    this.cursorHmacSecret = config.get('SEARCH_CURSOR_HMAC_SECRET', {
      infer: true,
    });
  }

  async listOrganizations(query: {
    q?: string;
    type?: AdminOrganizationTypeFilter;
    capability?: AdminOrganizationCapabilityFilter;
    status?: AdminOrganizationStatusFilter;
    limit?: number;
    cursor?: string;
  }): Promise<AdminOrganizationsListResult> {
    const limit = resolvePageSize(query.limit);
    const searchQuery = normalizeSearchQuery(query.q);
    const scope: AdminOrganizationsCursorScope = {
      q: searchQuery,
      type: query.type ?? null,
      capability: query.capability ?? null,
      status: query.status ?? null,
    };
    const cursor = query.cursor
      ? decodeAdminOrganizationsCursor({
          cursor: query.cursor,
          scope,
          hmacSecret: this.cursorHmacSecret,
        })
      : null;

    const filters: SQL[] = [];
    if (query.type !== undefined) {
      filters.push(eq(organizations.type, query.type));
    }
    if (query.capability !== undefined) {
      filters.push(eq(organizations.capability, query.capability));
    }
    if (query.status !== undefined) {
      filters.push(eq(organizations.status, query.status));
    }
    if (searchQuery !== null) {
      filters.push(
        ilike(organizations.name, `%${escapeIlikePattern(searchQuery)}%`),
      );
    }
    if (cursor !== null) {
      filters.push(
        or(
          lt(organizations.createdAt, cursor.createdAt),
          and(
            eq(organizations.createdAt, cursor.createdAt),
            lt(organizations.id, cursor.id),
          ),
        )!,
      );
    }

    const rows = await this.database.db
      .select(adminOrganizationSelect)
      .from(organizations)
      .where(filters.length > 0 ? and(...filters) : undefined)
      .orderBy(desc(organizations.createdAt), desc(organizations.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
      items: pageRows.map(toAdminOrganizationListItem),
      pagination: {
        limit,
        hasMore,
        nextCursor:
          hasMore && last
            ? encodeAdminOrganizationsCursor({
                scope,
                createdAt: last.createdAt,
                id: last.id,
                hmacSecret: this.cursorHmacSecret,
              })
            : null,
      },
    };
  }

  async getOrganizationById(
    organizationId: string,
  ): Promise<AdminOrganizationListItem> {
    const rows = await this.database.db
      .select(adminOrganizationSelect)
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    const row = rows[0];
    if (row === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return toAdminOrganizationListItem(row);
  }

  /**
   * Approves a pending organization (or repairs ACTIVE rows missing approval
   * metadata). REJECTED and SUSPENDED orgs cannot be approved via this path.
   */
  async approveOrganization(
    actorUserId: string,
    organizationId: string,
  ): Promise<AdminOrganizationListItem> {
    return this.database.db.transaction(async (tx) => {
      const [locked] = await tx
        .select(adminOrganizationSelect)
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1)
        .for('update');

      if (locked === undefined) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      if (locked.status === 'REJECTED') {
        throw new ConflictException(
          ADMIN_ORGANIZATIONS_APPROVE_REJECTED_CONFLICT_MESSAGE,
        );
      }

      if (locked.status === 'SUSPENDED') {
        throw new ConflictException(
          ADMIN_ORGANIZATIONS_APPROVE_SUSPENDED_CONFLICT_MESSAGE,
        );
      }

      if (
        locked.status === 'ACTIVE' &&
        locked.approvedAt !== null &&
        locked.approvedByUserId !== null
      ) {
        return toAdminOrganizationListItem(locked);
      }

      const now = new Date();
      const [updated] = await tx
        .update(organizations)
        .set({
          status: 'ACTIVE',
          approvedAt: locked.approvedAt ?? now,
          approvedByUserId: locked.approvedByUserId ?? actorUserId,
          updatedAt: now,
        })
        .where(eq(organizations.id, organizationId))
        .returning(adminOrganizationSelect);

      if (updated === undefined) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      await this.auditLogs.record(tx, {
        actorUserId,
        action: 'ORGANIZATION_APPROVED',
        resourceType: 'ORGANIZATION',
        resourceId: organizationId,
        beforeState: organizationApprovalSnapshot(locked),
        afterState: organizationApprovalSnapshot(updated),
      });

      return toAdminOrganizationListItem(updated);
    });
  }

  /**
   * Rejects a pending organization by status only. ACTIVE, already REJECTED,
   * and SUSPENDED organizations cannot be rejected via this path.
   */
  async rejectOrganization(
    actorUserId: string,
    organizationId: string,
  ): Promise<AdminOrganizationListItem> {
    return this.database.db.transaction(async (tx) => {
      const [locked] = await tx
        .select(adminOrganizationSelect)
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1)
        .for('update');

      if (locked === undefined) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      if (locked.status === 'ACTIVE') {
        throw new ConflictException(
          ADMIN_ORGANIZATIONS_REJECT_ACTIVE_CONFLICT_MESSAGE,
        );
      }

      if (locked.status === 'REJECTED') {
        throw new ConflictException(
          ADMIN_ORGANIZATIONS_REJECT_ALREADY_CONFLICT_MESSAGE,
        );
      }

      if (locked.status === 'SUSPENDED') {
        throw new ConflictException(
          ADMIN_ORGANIZATIONS_REJECT_SUSPENDED_CONFLICT_MESSAGE,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(organizations)
        .set({
          status: 'REJECTED',
          updatedAt: now,
        })
        .where(eq(organizations.id, organizationId))
        .returning(adminOrganizationSelect);

      if (updated === undefined) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      await this.auditLogs.record(tx, {
        actorUserId,
        action: 'ORGANIZATION_REJECTED',
        resourceType: 'ORGANIZATION',
        resourceId: organizationId,
        beforeState: { status: 'PENDING_VERIFICATION' },
        afterState: { status: 'REJECTED' },
      });

      return toAdminOrganizationListItem(updated);
    });
  }

  /**
   * Suspends or reactivates an organization. PENDING_VERIFICATION and REJECTED
   * organizations cannot change status through this path. Idempotent when the
   * organization is already in the target status.
   */
  async updateOrganizationStatus(
    actorUserId: string,
    organizationId: string,
    action: AdminOrganizationStatusAction,
  ): Promise<AdminOrganizationListItem> {
    return this.database.db.transaction(async (tx) => {
      const [locked] = await tx
        .select(adminOrganizationSelect)
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1)
        .for('update');

      if (locked === undefined) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      if (action === 'SUSPEND') {
        if (locked.status === 'PENDING_VERIFICATION') {
          throw new ConflictException(
            ADMIN_ORGANIZATIONS_STATUS_PENDING_SUSPEND_CONFLICT_MESSAGE,
          );
        }
        if (locked.status === 'REJECTED') {
          throw new ConflictException(
            ADMIN_ORGANIZATIONS_STATUS_REJECTED_SUSPEND_CONFLICT_MESSAGE,
          );
        }
        if (locked.status === 'SUSPENDED') {
          return toAdminOrganizationListItem(locked);
        }

        const [updated] = await tx
          .update(organizations)
          .set({
            status: 'SUSPENDED',
            updatedAt: new Date(),
          })
          .where(eq(organizations.id, organizationId))
          .returning(adminOrganizationSelect);

        if (updated === undefined) {
          throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
        }

        await this.auditLogs.record(tx, {
          actorUserId,
          action: 'ORGANIZATION_SUSPENDED',
          resourceType: 'ORGANIZATION',
          resourceId: organizationId,
          beforeState: { status: 'ACTIVE' },
          afterState: { status: 'SUSPENDED' },
        });

        return toAdminOrganizationListItem(updated);
      }

      if (locked.status === 'PENDING_VERIFICATION') {
        throw new ConflictException(
          ADMIN_ORGANIZATIONS_STATUS_PENDING_REACTIVATE_CONFLICT_MESSAGE,
        );
      }
      if (locked.status === 'REJECTED') {
        throw new ConflictException(
          ADMIN_ORGANIZATIONS_STATUS_REJECTED_REACTIVATE_CONFLICT_MESSAGE,
        );
      }
      if (locked.status === 'ACTIVE') {
        return toAdminOrganizationListItem(locked);
      }

      const [updated] = await tx
        .update(organizations)
        .set({
          status: 'ACTIVE',
          updatedAt: new Date(),
        })
        .where(eq(organizations.id, organizationId))
        .returning(adminOrganizationSelect);

      if (updated === undefined) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      await this.auditLogs.record(tx, {
        actorUserId,
        action: 'ORGANIZATION_REACTIVATED',
        resourceType: 'ORGANIZATION',
        resourceId: organizationId,
        beforeState: { status: 'SUSPENDED' },
        afterState: { status: 'ACTIVE' },
      });

      return toAdminOrganizationListItem(updated);
    });
  }
}

function organizationApprovalSnapshot(row: {
  status: string;
  approvedAt: Date | null;
  approvedByUserId: string | null;
}): Record<string, unknown> {
  return {
    status: row.status,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    approvedByUserId: row.approvedByUserId,
  };
}

function toAdminOrganizationListItem(row: {
  id: string;
  name: string;
  type: AdminOrganizationListItem['type'];
  capability: AdminOrganizationListItem['capability'];
  status: AdminOrganizationListItem['status'];
  registrationNumber: string | null;
  createdByUserId: string;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}): AdminOrganizationListItem {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    capability: row.capability,
    status: row.status,
    registrationNumber: row.registrationNumber,
    createdByUserId: row.createdByUserId,
    approvedAt: row.approvedAt,
    approvedByUserId: row.approvedByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function resolvePageSize(limit: number | undefined): number {
  if (limit === undefined || !Number.isInteger(limit) || limit < 1) {
    return ADMIN_ORGANIZATIONS_DEFAULT_PAGE_SIZE;
  }
  return Math.min(limit, ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE);
}

function normalizeSearchQuery(q: string | undefined): string | null {
  if (q === undefined) {
    return null;
  }
  const trimmed = q.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function escapeIlikePattern(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}
