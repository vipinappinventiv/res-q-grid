import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, ilike, isNull, lt, or, type SQL } from 'drizzle-orm';
import type { AppConfig } from '../../../config/env.validation';
import {
  ADMIN_USERS_DEFAULT_PAGE_SIZE,
  ADMIN_USERS_MAX_PAGE_SIZE,
} from '../../../constants/admin-users.constants';
import {
  ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE,
  USER_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import {
  memberships,
  organizations,
  sessions,
  users,
} from '../../../database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import type { AdminUserStatusFilter } from '../dto/list-admin-users-query.dto';
import {
  decodeAdminUserOrganizationsCursor,
  encodeAdminUserOrganizationsCursor,
  type AdminUserOrganizationsCursorScope,
} from './admin-user-organizations-cursor';
import {
  decodeAdminUsersCursor,
  encodeAdminUsersCursor,
  type AdminUsersCursorScope,
} from './admin-users-cursor';

export interface AdminUserListItem {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  platformRole: 'USER' | 'SUPER_ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
  otpVerifiedAt: Date | null;
  profilePicUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Safe column projection shared by list and get-by-id (no auth secrets). */
const adminUserSelect = {
  id: users.id,
  fullName: users.fullName,
  email: users.email,
  phone: users.phone,
  platformRole: users.platformRole,
  status: users.status,
  otpVerifiedAt: users.otpVerifiedAt,
  profilePicUrl: users.profilePicUrl,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
} as const;

export interface AdminUsersListResult {
  items: AdminUserListItem[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

export interface AdminUserOrganizationItem {
  organizationId: string;
  organizationName: string;
  organizationType: (typeof organizations.$inferSelect)['type'];
  capability: (typeof organizations.$inferSelect)['capability'];
  organizationStatus: (typeof organizations.$inferSelect)['status'];
  membershipId: string;
  role: (typeof memberships.$inferSelect)['role'];
  membershipStatus: (typeof memberships.$inferSelect)['status'];
  startedAt: Date;
  endedAt: Date | null;
}

export interface AdminUserOrganizationsListResult {
  items: AdminUserOrganizationItem[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

const adminUserOrganizationSelect = {
  organizationId: organizations.id,
  organizationName: organizations.name,
  organizationType: organizations.type,
  capability: organizations.capability,
  organizationStatus: organizations.status,
  membershipId: memberships.id,
  role: memberships.role,
  membershipStatus: memberships.status,
  startedAt: memberships.startedAt,
  endedAt: memberships.endedAt,
  membershipCreatedAt: memberships.createdAt,
} as const;

@Injectable()
export class AdminUsersService {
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

  async listUsers(query: {
    q?: string;
    status?: AdminUserStatusFilter;
    limit?: number;
    cursor?: string;
  }): Promise<AdminUsersListResult> {
    const limit = resolvePageSize(query.limit);
    const searchQuery = normalizeSearchQuery(query.q);
    const scope: AdminUsersCursorScope = {
      q: searchQuery,
      status: query.status ?? null,
    };
    const cursor = query.cursor
      ? decodeAdminUsersCursor({
          cursor: query.cursor,
          scope,
          hmacSecret: this.cursorHmacSecret,
        })
      : null;

    const filters: SQL[] = [];
    if (query.status !== undefined) {
      filters.push(eq(users.status, query.status));
    }
    if (searchQuery !== null) {
      const pattern = `%${escapeIlikePattern(searchQuery)}%`;
      filters.push(
        or(
          ilike(users.fullName, pattern),
          ilike(users.email, pattern),
          ilike(users.phone, pattern),
        )!,
      );
    }
    if (cursor !== null) {
      filters.push(
        or(
          lt(users.createdAt, cursor.createdAt),
          and(eq(users.createdAt, cursor.createdAt), lt(users.id, cursor.id)),
        )!,
      );
    }

    const rows = await this.database.db
      .select(adminUserSelect)
      .from(users)
      .where(filters.length > 0 ? and(...filters) : undefined)
      .orderBy(desc(users.createdAt), desc(users.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
      items: pageRows.map(toAdminUserListItem),
      pagination: {
        limit,
        hasMore,
        nextCursor:
          hasMore && last
            ? encodeAdminUsersCursor({
                scope,
                createdAt: last.createdAt,
                id: last.id,
                hmacSecret: this.cursorHmacSecret,
              })
            : null,
      },
    };
  }

  async getUserById(userId: string): Promise<AdminUserListItem> {
    const rows = await this.database.db
      .select(adminUserSelect)
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const row = rows[0];
    if (row === undefined) {
      throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
    }

    return toAdminUserListItem(row);
  }

  async getUserOrganizations(
    userId: string,
    query: { limit?: number; cursor?: string },
  ): Promise<AdminUserOrganizationsListResult> {
    await this.assertUserExists(userId);

    const limit = resolvePageSize(query.limit);
    const scope: AdminUserOrganizationsCursorScope = { userId };
    const cursor = query.cursor
      ? decodeAdminUserOrganizationsCursor({
          cursor: query.cursor,
          scope,
          hmacSecret: this.cursorHmacSecret,
        })
      : null;

    const filters: SQL[] = [eq(memberships.userId, userId)];
    if (cursor !== null) {
      filters.push(
        or(
          lt(memberships.createdAt, cursor.createdAt),
          and(
            eq(memberships.createdAt, cursor.createdAt),
            lt(memberships.id, cursor.id),
          ),
        )!,
      );
    }

    const rows = await this.database.db
      .select(adminUserOrganizationSelect)
      .from(memberships)
      .innerJoin(
        organizations,
        eq(memberships.organizationId, organizations.id),
      )
      .where(and(...filters))
      .orderBy(desc(memberships.createdAt), desc(memberships.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
      items: pageRows.map(toAdminUserOrganizationItem),
      pagination: {
        limit,
        hasMore,
        nextCursor:
          hasMore && last
            ? encodeAdminUserOrganizationsCursor({
                scope,
                createdAt: last.membershipCreatedAt,
                id: last.membershipId,
                hmacSecret: this.cursorHmacSecret,
              })
            : null,
      },
    };
  }

  /**
   * Suspends a platform user and revokes all non-revoked sessions atomically.
   * Idempotent when the user is already SUSPENDED; still clears any leftover
   * active sessions. Self-suspension is rejected.
   */
  async suspendUser(
    actorUserId: string,
    userId: string,
  ): Promise<AdminUserListItem> {
    if (actorUserId === userId) {
      throw new ForbiddenException(ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE);
    }

    return this.database.db.transaction(async (tx) => {
      const [locked] = await tx
        .select(adminUserSelect)
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
        .for('update');

      if (locked === undefined) {
        throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
      }

      const now = new Date();
      let userRow = locked;

      if (locked.status !== 'SUSPENDED') {
        const [updated] = await tx
          .update(users)
          .set({
            status: 'SUSPENDED',
            updatedAt: now,
          })
          .where(eq(users.id, userId))
          .returning(adminUserSelect);

        if (updated === undefined) {
          throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
        }
        userRow = updated;

        await this.auditLogs.record(tx, {
          actorUserId,
          action: 'USER_SUSPENDED',
          resourceType: 'USER',
          resourceId: userId,
          beforeState: { status: 'ACTIVE' },
          afterState: { status: 'SUSPENDED' },
        });
      }

      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));

      return toAdminUserListItem(userRow);
    });
  }

  /**
   * Reactivates a suspended platform user.
   * Idempotent when already ACTIVE (no write). Does not restore revoked sessions
   * or change memberships / platformRole.
   */
  async reactivateUser(
    actorUserId: string,
    userId: string,
  ): Promise<AdminUserListItem> {
    return this.database.db.transaction(async (tx) => {
      const [locked] = await tx
        .select(adminUserSelect)
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
        .for('update');

      if (locked === undefined) {
        throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
      }

      if (locked.status === 'ACTIVE') {
        return toAdminUserListItem(locked);
      }

      const [updated] = await tx
        .update(users)
        .set({
          status: 'ACTIVE',
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId))
        .returning(adminUserSelect);

      if (updated === undefined) {
        throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
      }

      await this.auditLogs.record(tx, {
        actorUserId,
        action: 'USER_REACTIVATED',
        resourceType: 'USER',
        resourceId: userId,
        beforeState: { status: 'SUSPENDED' },
        afterState: { status: 'ACTIVE' },
      });

      return toAdminUserListItem(updated);
    });
  }

  private async assertUserExists(userId: string): Promise<void> {
    const found = await this.database.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (found[0] === undefined) {
      throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
    }
  }
}

function toAdminUserListItem(row: {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  platformRole: AdminUserListItem['platformRole'];
  status: AdminUserListItem['status'];
  otpVerifiedAt: Date | null;
  profilePicUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}): AdminUserListItem {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    platformRole: row.platformRole,
    status: row.status,
    otpVerifiedAt: row.otpVerifiedAt,
    profilePicUrl: row.profilePicUrl,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toAdminUserOrganizationItem(row: {
  organizationId: string;
  organizationName: string;
  organizationType: AdminUserOrganizationItem['organizationType'];
  capability: AdminUserOrganizationItem['capability'];
  organizationStatus: AdminUserOrganizationItem['organizationStatus'];
  membershipId: string;
  role: AdminUserOrganizationItem['role'];
  membershipStatus: AdminUserOrganizationItem['membershipStatus'];
  startedAt: Date;
  endedAt: Date | null;
}): AdminUserOrganizationItem {
  return {
    organizationId: row.organizationId,
    organizationName: row.organizationName,
    organizationType: row.organizationType,
    capability: row.capability,
    organizationStatus: row.organizationStatus,
    membershipId: row.membershipId,
    role: row.role,
    membershipStatus: row.membershipStatus,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
  };
}

function resolvePageSize(limit: number | undefined): number {
  if (limit === undefined || !Number.isInteger(limit) || limit < 1) {
    return ADMIN_USERS_DEFAULT_PAGE_SIZE;
  }
  return Math.min(limit, ADMIN_USERS_MAX_PAGE_SIZE);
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
