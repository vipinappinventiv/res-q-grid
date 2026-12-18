import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, asc, desc, eq, lt, or, type SQL } from 'drizzle-orm';
import type { AppConfig } from '../../../config/env.validation';
import {
  ORGANIZATION_MEMBERS_DEFAULT_PAGE_SIZE,
  ORGANIZATION_MEMBERS_MAX_PAGE_SIZE,
} from '../../../constants/organization-members.constants';
import {
  ORGANIZATION_LAST_OWNER_CONFLICT_MESSAGE,
  ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE,
  ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE,
  ORGANIZATION_MEMBERS_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_MEMBER_SELF_REMOVE_FORBIDDEN_MESSAGE,
  ORGANIZATION_MEMBER_SELF_ROLE_FORBIDDEN_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  ORGANIZATION_OWNER_LEAVE_CONFLICT_MESSAGE,
} from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import { memberships, organizations, users } from '../../../database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import type { AuthenticatedSessionContext } from '../../auth/session-auth.types';
import type { OrganizationMembersStatusFilter } from '../dto/list-organization-members-query.dto';
import type { JoinRequestAssignableRole } from '../organization-authorization';
import {
  ORGANIZATION_ACTIONS,
  canAssignMembershipRole,
  canPerformOrganizationAction,
  canRemoveMembershipRole,
  type OrganizationMembershipRole,
} from '../organization-authorization';
import {
  decodeOrganizationMembersCursor,
  encodeOrganizationMembersCursor,
  type OrganizationMembersCursorScope,
} from './organization-members-cursor';

export interface OrganizationMemberPublicItem {
  membershipId: string;
  userId: string;
  fullName: string;
  role: OrganizationMembershipRole;
  status: 'ACTIVE' | 'INACTIVE';
  startedAt: Date;
  endedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrganizationMemberPrivilegedItem extends OrganizationMemberPublicItem {
  email: string;
  phone: string;
  userStatus: 'ACTIVE' | 'SUSPENDED';
}

export type OrganizationMemberItem =
  OrganizationMemberPublicItem | OrganizationMemberPrivilegedItem;

export interface OrganizationMembersListResult {
  items: OrganizationMemberItem[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

const memberRowSelect = {
  membershipId: memberships.id,
  userId: memberships.userId,
  role: memberships.role,
  status: memberships.status,
  startedAt: memberships.startedAt,
  endedAt: memberships.endedAt,
  createdAt: memberships.createdAt,
  updatedAt: memberships.updatedAt,
  fullName: users.fullName,
  email: users.email,
  phone: users.phone,
  userStatus: users.status,
} as const;

type MemberRow = {
  membershipId: string;
  userId: string;
  role: OrganizationMembershipRole;
  status: 'ACTIVE' | 'INACTIVE';
  startedAt: Date;
  endedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  fullName: string;
  email: string;
  phone: string;
  userStatus: 'ACTIVE' | 'SUSPENDED';
};

type LockedMembership = {
  id: string;
  userId: string;
  organizationId: string;
  role: OrganizationMembershipRole;
  status: 'ACTIVE' | 'INACTIVE';
};

type MembersTx = Parameters<
  Parameters<DatabaseService['db']['transaction']>[0]
>[0];

@Injectable()
export class OrganizationMembersService {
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

  async listMembers(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    query: {
      status?: OrganizationMembersStatusFilter;
      limit?: number;
      cursor?: string;
    },
  ): Promise<OrganizationMembersListResult> {
    const actor = await this.requireActiveMembership(
      auth.userId,
      organizationId,
    );
    const includePrivileged = canViewMemberHistory(actor.role);
    const statusFilter = query.status ?? 'ACTIVE';

    if (statusFilter !== 'ACTIVE' && !includePrivileged) {
      throw new ForbiddenException(
        ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE,
      );
    }

    const limit = resolvePageSize(query.limit);
    const scope: OrganizationMembersCursorScope = {
      organizationId,
      status: statusFilter,
    };
    const cursor = query.cursor
      ? decodeOrganizationMembersCursor({
          cursor: query.cursor,
          scope,
          hmacSecret: this.cursorHmacSecret,
        })
      : null;

    const filters: SQL[] = [eq(memberships.organizationId, organizationId)];
    if (statusFilter === 'ACTIVE' || statusFilter === 'INACTIVE') {
      filters.push(eq(memberships.status, statusFilter));
    }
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
      .select(memberRowSelect)
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(and(...filters))
      .orderBy(desc(memberships.createdAt), desc(memberships.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
      items: pageRows.map((row) => toMemberItem(row, includePrivileged)),
      pagination: {
        limit,
        hasMore,
        nextCursor:
          hasMore && last
            ? encodeOrganizationMembersCursor({
                scope,
                createdAt: last.createdAt,
                id: last.membershipId,
                hmacSecret: this.cursorHmacSecret,
              })
            : null,
      },
    };
  }

  async getMemberById(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    membershipId: string,
  ): Promise<OrganizationMemberItem> {
    const actor = await this.requireActiveMembership(
      auth.userId,
      organizationId,
    );
    const includePrivileged = canViewMemberHistory(actor.role);

    const [row] = await this.database.db
      .select(memberRowSelect)
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(
        and(
          eq(memberships.id, membershipId),
          eq(memberships.organizationId, organizationId),
        ),
      )
      .limit(1);

    if (row === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    if (row.status === 'INACTIVE' && !includePrivileged) {
      throw new ForbiddenException(
        ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE,
      );
    }

    return toMemberItem(row, includePrivileged);
  }

  /**
   * Soft-ends the caller's ACTIVE membership. OWNER cannot leave.
   * Allowed for every organization lifecycle status.
   */
  async leave(
    auth: AuthenticatedSessionContext,
    organizationId: string,
  ): Promise<OrganizationMemberItem> {
    return this.database.db.transaction(async (tx) => {
      await lockOrganization(tx, organizationId);

      const actor = await lockActiveActorMembership(
        tx,
        auth.userId,
        organizationId,
      );
      if (actor.role === 'OWNER') {
        throw new ConflictException(ORGANIZATION_OWNER_LEAVE_CONFLICT_MESSAGE);
      }

      const ended = await softEndMembership(tx, actor.id);
      await this.auditLogs.record(tx, {
        actorUserId: auth.userId,
        action: 'MEMBERSHIP_LEFT',
        resourceType: 'MEMBERSHIP',
        resourceId: actor.id,
        beforeState: { status: 'ACTIVE', role: actor.role },
        afterState: { status: 'INACTIVE', role: actor.role },
        metadata: { organizationId },
      });

      return this.loadMemberItem(tx, ended, canViewMemberHistory(actor.role));
    });
  }

  /**
   * Soft-removes an ACTIVE membership. Self-removal is forbidden.
   */
  async removeMember(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    membershipId: string,
  ): Promise<OrganizationMemberItem> {
    return this.database.db.transaction(async (tx) => {
      const organization = await lockOrganization(tx, organizationId);
      const actor = await lockActiveActorMembership(
        tx,
        auth.userId,
        organizationId,
      );
      if (
        !canPerformOrganizationAction(
          actor.role,
          ORGANIZATION_ACTIONS.REMOVE_MEMBER,
        )
      ) {
        throw new ForbiddenException(
          ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE,
        );
      }
      if (organization.status !== 'ACTIVE') {
        throw new ConflictException(
          ORGANIZATION_MEMBERS_STATUS_CONFLICT_MESSAGE,
        );
      }

      const target = await lockTargetMembership(
        tx,
        organizationId,
        membershipId,
      );
      if (target.userId === auth.userId) {
        throw new ForbiddenException(
          ORGANIZATION_MEMBER_SELF_REMOVE_FORBIDDEN_MESSAGE,
        );
      }
      if (!canRemoveMembershipRole(actor.role, target.role)) {
        throw new ForbiddenException(
          ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE,
        );
      }

      await assertOwnerRemainsAfterChange(tx, organizationId, target, null);

      const ended = await softEndMembership(tx, target.id);
      await this.auditLogs.record(tx, {
        actorUserId: auth.userId,
        action: 'MEMBERSHIP_REMOVED',
        resourceType: 'MEMBERSHIP',
        resourceId: target.id,
        beforeState: { status: 'ACTIVE', role: target.role },
        afterState: { status: 'INACTIVE', role: target.role },
        metadata: { organizationId },
      });

      return this.loadMemberItem(tx, ended, canViewMemberHistory(actor.role));
    });
  }

  /**
   * Changes an ACTIVE membership role. OWNER cannot be assigned.
   */
  async changeMemberRole(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    membershipId: string,
    nextRole: JoinRequestAssignableRole,
  ): Promise<OrganizationMemberItem> {
    return this.database.db.transaction(async (tx) => {
      const organization = await lockOrganization(tx, organizationId);
      const actor = await lockActiveActorMembership(
        tx,
        auth.userId,
        organizationId,
      );
      if (
        !canPerformOrganizationAction(
          actor.role,
          ORGANIZATION_ACTIONS.CHANGE_MEMBER_ROLE,
        )
      ) {
        throw new ForbiddenException(
          ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE,
        );
      }
      if (organization.status !== 'ACTIVE') {
        throw new ConflictException(
          ORGANIZATION_MEMBERS_STATUS_CONFLICT_MESSAGE,
        );
      }

      const target = await lockTargetMembership(
        tx,
        organizationId,
        membershipId,
      );
      if (target.userId === auth.userId) {
        throw new ForbiddenException(
          ORGANIZATION_MEMBER_SELF_ROLE_FORBIDDEN_MESSAGE,
        );
      }
      if (actor.role === 'ADMIN' && target.role === 'OWNER') {
        throw new ForbiddenException(
          ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE,
        );
      }
      if (!canAssignMembershipRole(actor.role, nextRole)) {
        throw new ForbiddenException(
          ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE,
        );
      }

      if (target.role !== nextRole) {
        await assertOwnerRemainsAfterChange(
          tx,
          organizationId,
          target,
          nextRole,
        );

        const now = new Date();
        const [updated] = await tx
          .update(memberships)
          .set({
            role: nextRole,
            updatedAt: now,
          })
          .where(
            and(
              eq(memberships.id, target.id),
              eq(memberships.status, 'ACTIVE'),
            ),
          )
          .returning({ id: memberships.id });

        if (updated === undefined) {
          throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
        }

        await this.auditLogs.record(tx, {
          actorUserId: auth.userId,
          action: 'MEMBERSHIP_ROLE_CHANGED',
          resourceType: 'MEMBERSHIP',
          resourceId: target.id,
          beforeState: { role: target.role },
          afterState: { role: nextRole },
          metadata: { organizationId },
        });
      }

      return this.loadMemberItem(
        tx,
        target.id,
        canViewMemberHistory(actor.role),
      );
    });
  }

  private async requireActiveMembership(
    userId: string,
    organizationId: string,
  ): Promise<{ role: OrganizationMembershipRole }> {
    const [membership] = await this.database.db
      .select({ role: memberships.role })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, userId),
          eq(memberships.organizationId, organizationId),
          eq(memberships.status, 'ACTIVE'),
        ),
      )
      .limit(1);

    if (membership === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return { role: membership.role };
  }

  private async loadMemberItem(
    tx: MembersTx,
    membershipId: string,
    includePrivileged: boolean,
  ): Promise<OrganizationMemberItem> {
    const [row] = await tx
      .select(memberRowSelect)
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(eq(memberships.id, membershipId))
      .limit(1);

    if (row === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return toMemberItem(row, includePrivileged);
  }
}

async function lockOrganization(
  tx: MembersTx,
  organizationId: string,
): Promise<{ id: string; status: string }> {
  const [organization] = await tx
    .select({
      id: organizations.id,
      status: organizations.status,
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1)
    .for('update');

  if (organization === undefined) {
    throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
  }

  return organization;
}

async function lockActiveActorMembership(
  tx: MembersTx,
  userId: string,
  organizationId: string,
): Promise<LockedMembership> {
  const [membership] = await tx
    .select({
      id: memberships.id,
      userId: memberships.userId,
      organizationId: memberships.organizationId,
      role: memberships.role,
      status: memberships.status,
    })
    .from(memberships)
    .where(
      and(
        eq(memberships.userId, userId),
        eq(memberships.organizationId, organizationId),
        eq(memberships.status, 'ACTIVE'),
      ),
    )
    .limit(1)
    .for('update');

  if (membership === undefined) {
    throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
  }

  return membership;
}

async function lockTargetMembership(
  tx: MembersTx,
  organizationId: string,
  membershipId: string,
): Promise<LockedMembership> {
  const [membership] = await tx
    .select({
      id: memberships.id,
      userId: memberships.userId,
      organizationId: memberships.organizationId,
      role: memberships.role,
      status: memberships.status,
    })
    .from(memberships)
    .where(
      and(
        eq(memberships.id, membershipId),
        eq(memberships.organizationId, organizationId),
      ),
    )
    .limit(1)
    .for('update');

  if (membership === undefined || membership.status !== 'ACTIVE') {
    throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
  }

  return membership;
}

/**
 * When a mutation would remove OWNER status from the target, lock ACTIVE
 * OWNER rows in ID order and reject if none would remain.
 */
async function assertOwnerRemainsAfterChange(
  tx: MembersTx,
  organizationId: string,
  target: LockedMembership,
  nextRole: OrganizationMembershipRole | null,
): Promise<void> {
  const losesOwner =
    target.role === 'OWNER' && (nextRole === null || nextRole !== 'OWNER');
  if (!losesOwner) {
    return;
  }

  const ownerRows = await tx
    .select({ id: memberships.id })
    .from(memberships)
    .where(
      and(
        eq(memberships.organizationId, organizationId),
        eq(memberships.role, 'OWNER'),
        eq(memberships.status, 'ACTIVE'),
      ),
    )
    .orderBy(asc(memberships.id))
    .for('update');

  if (ownerRows.length <= 1) {
    throw new ConflictException(ORGANIZATION_LAST_OWNER_CONFLICT_MESSAGE);
  }
}

async function softEndMembership(
  tx: MembersTx,
  membershipId: string,
): Promise<string> {
  const now = new Date();
  const [updated] = await tx
    .update(memberships)
    .set({
      status: 'INACTIVE',
      endedAt: now,
      updatedAt: now,
    })
    .where(
      and(eq(memberships.id, membershipId), eq(memberships.status, 'ACTIVE')),
    )
    .returning({ id: memberships.id });

  if (updated === undefined) {
    throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
  }

  return updated.id;
}

function canViewMemberHistory(role: string): boolean {
  return canPerformOrganizationAction(
    role,
    ORGANIZATION_ACTIONS.LIST_MEMBER_HISTORY,
  );
}

function toMemberItem(
  row: MemberRow,
  includePrivileged: boolean,
): OrganizationMemberItem {
  const base: OrganizationMemberPublicItem = {
    membershipId: row.membershipId,
    userId: row.userId,
    fullName: row.fullName,
    role: row.role,
    status: row.status,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };

  if (!includePrivileged) {
    return base;
  }

  return {
    ...base,
    email: row.email,
    phone: row.phone,
    userStatus: row.userStatus,
  };
}

function resolvePageSize(limit: number | undefined): number {
  if (limit === undefined || !Number.isInteger(limit) || limit < 1) {
    return ORGANIZATION_MEMBERS_DEFAULT_PAGE_SIZE;
  }
  return Math.min(limit, ORGANIZATION_MEMBERS_MAX_PAGE_SIZE);
}
