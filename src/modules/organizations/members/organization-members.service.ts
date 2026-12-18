import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, lt, or, type SQL } from 'drizzle-orm';
import type { AppConfig } from '../../../config/env.validation';
import {
  ORGANIZATION_MEMBERS_DEFAULT_PAGE_SIZE,
  ORGANIZATION_MEMBERS_MAX_PAGE_SIZE,
} from '../../../constants/organization-members.constants';
import {
  ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import { memberships, users } from '../../../database/schema';
import type { AuthenticatedSessionContext } from '../../auth/session-auth.types';
import type { OrganizationMembersStatusFilter } from '../dto/list-organization-members-query.dto';
import {
  ORGANIZATION_ACTIONS,
  canPerformOrganizationAction,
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

@Injectable()
export class OrganizationMembersService {
  private readonly cursorHmacSecret: string;

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService<AppConfig, true>,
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
