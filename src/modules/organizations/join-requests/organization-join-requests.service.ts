import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, lt, or, SQL } from 'drizzle-orm';
import type { AppConfig } from '../../../config/env.validation';
import {
  JOIN_REQUEST_ALREADY_MEMBER_MESSAGE,
  JOIN_REQUEST_DUPLICATE_PENDING_MESSAGE,
  JOIN_REQUEST_FORBIDDEN_MESSAGE,
  JOIN_REQUEST_NOT_FOUND_MESSAGE,
  JOIN_REQUEST_NOT_JOINABLE_MESSAGE,
  JOIN_REQUEST_ORG_NOT_ACTIVE_MESSAGE,
  JOIN_REQUEST_STATE_CONFLICT_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import {
  ORGANIZATION_JOIN_REQUEST_DEFAULT_PAGE_SIZE,
  ORGANIZATION_JOIN_REQUEST_MAX_PAGE_SIZE,
} from '../../../constants/organization-join-request.constants';
import { DatabaseService } from '../../../database/database.service';
import {
  memberships,
  organizationJoinRequests,
  organizations,
  users,
} from '../../../database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import type { AuthenticatedSessionContext } from '../../auth/session-auth.types';
import type { DecideJoinRequestDto } from '../dto/decide-join-request.dto';
import type { JoinRequestStatusFilter } from '../dto/list-join-requests-query.dto';
import {
  ORGANIZATION_ACTIONS,
  canAssignMembershipRole,
  canPerformOrganizationAction,
  type OrganizationMembershipRole,
} from '../organization-authorization';
import { lockMembershipPair } from './membership-pair-lock';
import {
  decodeJoinRequestCursor,
  encodeJoinRequestCursor,
  type JoinRequestCursorScope,
} from './organization-join-request-cursor';

export interface JoinRequestSummary {
  id: string;
  organizationId: string;
  status: string;
  message: string | null;
  createdAt: Date;
}

export interface IncomingJoinRequestItem {
  id: string;
  organizationId: string;
  user: {
    id: string;
    name: string;
    email: string;
  };
  message: string | null;
  status: string;
  createdAt: Date;
  reviewedAt: Date | null;
  reviewNote: string | null;
}

export interface MyJoinRequestItem {
  id: string;
  organization: {
    id: string;
    name: string;
    type: string;
    capability: string;
    status: string;
  };
  message: string | null;
  status: string;
  createdAt: Date;
  reviewedAt: Date | null;
  reviewNote: string | null;
}

export interface JoinRequestListResult<T> {
  items: T[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

@Injectable()
export class OrganizationJoinRequestsService {
  private readonly cursorHmacSecret: string;

  /**
   * Test-only hook invoked after an APPROVE membership insert and before the
   * join-request status update. Throw to force transaction rollback.
   */
  afterApproveMembershipInsert?: () => void | Promise<void>;

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService<AppConfig, true>,
    private readonly auditLogs: AuditLogsService,
  ) {
    this.cursorHmacSecret = config.get('SEARCH_CURSOR_HMAC_SECRET', {
      infer: true,
    });
  }

  /**
   * Submit uses a transaction-scoped advisory lock on (userId, organizationId)
   * shared with APPROVE membership creation (`lockMembershipPair`). That
   * serializes "check no ACTIVE membership → insert PENDING" against
   * "insert ACTIVE membership" for the same pair without global locks.
   */
  async submit(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    message: string | null | undefined,
  ): Promise<{ request: JoinRequestSummary }> {
    const organization = await this.loadOrganization(organizationId);
    if (organization === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }
    if (!isJoinableOrganization(organization)) {
      throw new NotFoundException(JOIN_REQUEST_NOT_JOINABLE_MESSAGE);
    }

    try {
      return await this.database.db.transaction(async (tx) => {
        // Prevents race conditions between membership creation and join-request
        // operations for the same user-organization pair.
        // PostgreSQL advisory transaction lock makes concurrent operations for
        // the same pair wait until the current transaction completes.
        // The lock is automatically released when the transaction ends.
        await lockMembershipPair(tx, auth.userId, organizationId);

        const activeMembership = await this.findActiveMembership(
          auth.userId,
          organizationId,
          tx,
        );
        if (activeMembership !== undefined) {
          throw new ConflictException(JOIN_REQUEST_ALREADY_MEMBER_MESSAGE);
        }

        const [created] = await tx
          .insert(organizationJoinRequests)
          .values({
            organizationId,
            userId: auth.userId,
            message: message ?? null,
            status: 'PENDING',
          })
          .returning({
            id: organizationJoinRequests.id,
            organizationId: organizationJoinRequests.organizationId,
            status: organizationJoinRequests.status,
            message: organizationJoinRequests.message,
            createdAt: organizationJoinRequests.createdAt,
          });

        if (created === undefined) {
          throw new Error('Join request insert returned no row.');
        }

        return { request: created };
      });
    } catch (error: unknown) {
      if (error instanceof ConflictException) {
        throw error;
      }
      if (isUniqueViolation(error)) {
        throw new ConflictException(JOIN_REQUEST_DUPLICATE_PENDING_MESSAGE);
      }
      throw error;
    }
  }

  async listIncoming(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    query: {
      status?: JoinRequestStatusFilter;
      limit?: number;
      cursor?: string;
    },
  ): Promise<JoinRequestListResult<IncomingJoinRequestItem>> {
    await this.assertActiveOwnerOrAdmin(auth.userId, organizationId);

    const limit = resolvePageSize(query.limit);
    const scope: JoinRequestCursorScope = {
      kind: 'incoming',
      organizationId,
      status: query.status ?? null,
    };
    const cursor = query.cursor
      ? decodeJoinRequestCursor({
          cursor: query.cursor,
          scope,
          hmacSecret: this.cursorHmacSecret,
        })
      : null;

    const filters: SQL[] = [
      eq(organizationJoinRequests.organizationId, organizationId),
    ];
    if (query.status !== undefined) {
      filters.push(eq(organizationJoinRequests.status, query.status));
    }
    if (cursor !== null) {
      filters.push(
        or(
          lt(organizationJoinRequests.createdAt, cursor.createdAt),
          and(
            eq(organizationJoinRequests.createdAt, cursor.createdAt),
            lt(organizationJoinRequests.id, cursor.id),
          ),
        )!,
      );
    }

    const rows = await this.database.db
      .select({
        id: organizationJoinRequests.id,
        organizationId: organizationJoinRequests.organizationId,
        message: organizationJoinRequests.message,
        status: organizationJoinRequests.status,
        createdAt: organizationJoinRequests.createdAt,
        reviewedAt: organizationJoinRequests.reviewedAt,
        reviewNote: organizationJoinRequests.reviewNote,
        userId: users.id,
        userName: users.fullName,
        userEmail: users.email,
      })
      .from(organizationJoinRequests)
      .innerJoin(users, eq(organizationJoinRequests.userId, users.id))
      .where(and(...filters))
      .orderBy(
        desc(organizationJoinRequests.createdAt),
        desc(organizationJoinRequests.id),
      )
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
      items: pageRows.map((row) => ({
        id: row.id,
        organizationId: row.organizationId,
        user: {
          id: row.userId,
          name: row.userName,
          email: row.userEmail,
        },
        message: row.message,
        status: row.status,
        createdAt: row.createdAt,
        reviewedAt: row.reviewedAt,
        reviewNote: row.reviewNote,
      })),
      pagination: {
        limit,
        hasMore,
        nextCursor:
          hasMore && last
            ? encodeJoinRequestCursor({
                scope,
                createdAt: last.createdAt,
                id: last.id,
                hmacSecret: this.cursorHmacSecret,
              })
            : null,
      },
    };
  }

  async listMine(
    auth: AuthenticatedSessionContext,
    query: {
      status?: JoinRequestStatusFilter;
      limit?: number;
      cursor?: string;
    },
  ): Promise<JoinRequestListResult<MyJoinRequestItem>> {
    const limit = resolvePageSize(query.limit);
    const scope: JoinRequestCursorScope = {
      kind: 'mine',
      userId: auth.userId,
      status: query.status ?? null,
    };
    const cursor = query.cursor
      ? decodeJoinRequestCursor({
          cursor: query.cursor,
          scope,
          hmacSecret: this.cursorHmacSecret,
        })
      : null;

    const filters: SQL[] = [eq(organizationJoinRequests.userId, auth.userId)];
    if (query.status !== undefined) {
      filters.push(eq(organizationJoinRequests.status, query.status));
    }
    if (cursor !== null) {
      filters.push(
        or(
          lt(organizationJoinRequests.createdAt, cursor.createdAt),
          and(
            eq(organizationJoinRequests.createdAt, cursor.createdAt),
            lt(organizationJoinRequests.id, cursor.id),
          ),
        )!,
      );
    }

    const rows = await this.database.db
      .select({
        id: organizationJoinRequests.id,
        message: organizationJoinRequests.message,
        status: organizationJoinRequests.status,
        createdAt: organizationJoinRequests.createdAt,
        reviewedAt: organizationJoinRequests.reviewedAt,
        reviewNote: organizationJoinRequests.reviewNote,
        organizationId: organizations.id,
        organizationName: organizations.name,
        organizationType: organizations.type,
        organizationCapability: organizations.capability,
        organizationStatus: organizations.status,
      })
      .from(organizationJoinRequests)
      .innerJoin(
        organizations,
        eq(organizationJoinRequests.organizationId, organizations.id),
      )
      .where(and(...filters))
      .orderBy(
        desc(organizationJoinRequests.createdAt),
        desc(organizationJoinRequests.id),
      )
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
      items: pageRows.map((row) => ({
        id: row.id,
        organization: {
          id: row.organizationId,
          name: row.organizationName,
          type: row.organizationType,
          capability: row.organizationCapability,
          status: row.organizationStatus,
        },
        message: row.message,
        status: row.status,
        createdAt: row.createdAt,
        reviewedAt: row.reviewedAt,
        reviewNote: row.reviewNote,
      })),
      pagination: {
        limit,
        hasMore,
        nextCursor:
          hasMore && last
            ? encodeJoinRequestCursor({
                scope,
                createdAt: last.createdAt,
                id: last.id,
                hmacSecret: this.cursorHmacSecret,
              })
            : null,
      },
    };
  }

  async decide(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    requestId: string,
    dto: DecideJoinRequestDto,
  ): Promise<{
    request: {
      id: string;
      status: string;
      reviewedAt: Date | null;
      reviewNote: string | null;
    };
    membership?: { id: string; role: string; status: string };
  }> {
    if (dto.decision === 'REJECT' && dto.assignedRole !== undefined) {
      throw new BadRequestException(
        'assignedRole must not be provided when rejecting a request.',
      );
    }
    if (dto.decision === 'APPROVE' && dto.assignedRole === undefined) {
      throw new BadRequestException(
        'assignedRole is required when approving a request.',
      );
    }

    return this.database.db.transaction(async (tx) => {
      const [request] = await tx
        .select({
          id: organizationJoinRequests.id,
          organizationId: organizationJoinRequests.organizationId,
          userId: organizationJoinRequests.userId,
          status: organizationJoinRequests.status,
        })
        .from(organizationJoinRequests)
        .where(eq(organizationJoinRequests.id, requestId))
        .limit(1)
        .for('update'); //Specific database row ko lock karta hai

      if (request === undefined || request.organizationId !== organizationId) {
        throw new NotFoundException(JOIN_REQUEST_NOT_FOUND_MESSAGE);
      }
      if (request.status !== 'PENDING') {
        throw new ConflictException(JOIN_REQUEST_STATE_CONFLICT_MESSAGE);
      }

      const approver = await this.findActiveMembership(
        auth.userId,
        organizationId,
        tx,
      );
      if (approver === undefined) {
        throw new NotFoundException(JOIN_REQUEST_NOT_FOUND_MESSAGE);
      }
      if (
        !canPerformOrganizationAction(
          approver.role,
          ORGANIZATION_ACTIONS.MANAGE_JOIN_REQUESTS,
        )
      ) {
        throw new ForbiddenException(JOIN_REQUEST_FORBIDDEN_MESSAGE);
      }

      const reviewNote = dto.reviewNote ?? null;
      const reviewedAt = new Date();

      if (dto.decision === 'REJECT') {
        const [updated] = await tx
          .update(organizationJoinRequests)
          .set({
            status: 'REJECTED',
            reviewedByUserId: auth.userId,
            reviewedAt,
            reviewNote,
            updatedAt: reviewedAt,
          })
          .where(
            and(
              eq(organizationJoinRequests.id, requestId),
              eq(organizationJoinRequests.status, 'PENDING'),
            ),
          )
          .returning({
            id: organizationJoinRequests.id,
            status: organizationJoinRequests.status,
            reviewedAt: organizationJoinRequests.reviewedAt,
            reviewNote: organizationJoinRequests.reviewNote,
          });

        if (updated === undefined) {
          throw new ConflictException(JOIN_REQUEST_STATE_CONFLICT_MESSAGE);
        }

        await this.auditLogs.record(tx, {
          actorUserId: auth.userId,
          action: 'JOIN_REQUEST_REJECTED',
          resourceType: 'ORGANIZATION_JOIN_REQUEST',
          resourceId: requestId,
          beforeState: { status: 'PENDING' },
          afterState: { status: 'REJECTED' },
        });

        return { request: updated };
      }

      const assignedRole = dto.assignedRole!;
      if (!canAssignMembershipRole(approver.role, assignedRole)) {
        throw new ForbiddenException(JOIN_REQUEST_FORBIDDEN_MESSAGE);
      }

      // Same (requester, org) advisory lock as submit() — see submit() docs.
      await lockMembershipPair(tx, request.userId, organizationId);

      // Serialize against Super Admin org lifecycle (approve/reject/status),
      // which also locks organizations with SELECT … FOR UPDATE.
      // Lock order: join_request → advisory pair → organization (admin locks
      // organization only, so this cannot deadlock with lifecycle updates).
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
      if (organization.status !== 'ACTIVE') {
        throw new ConflictException(JOIN_REQUEST_ORG_NOT_ACTIVE_MESSAGE);
      }

      const existingMembership = await this.findActiveMembership(
        request.userId,
        organizationId,
        tx,
      );
      if (existingMembership !== undefined) {
        throw new ConflictException(JOIN_REQUEST_ALREADY_MEMBER_MESSAGE);
      }

      let membership: { id: string; role: string; status: string };
      try {
        const [createdMembership] = await tx
          .insert(memberships)
          .values({
            userId: request.userId,
            organizationId,
            role: assignedRole,
            status: 'ACTIVE',
          })
          .returning({
            id: memberships.id,
            role: memberships.role,
            status: memberships.status,
          });

        if (createdMembership === undefined) {
          throw new Error('Membership insert returned no row.');
        }
        membership = createdMembership;
      } catch (error: unknown) {
        if (isUniqueViolation(error)) {
          throw new ConflictException(JOIN_REQUEST_ALREADY_MEMBER_MESSAGE);
        }
        throw error;
      }

      await this.afterApproveMembershipInsert?.();

      const [updated] = await tx
        .update(organizationJoinRequests)
        .set({
          status: 'APPROVED',
          reviewedByUserId: auth.userId,
          reviewedAt,
          reviewNote,
          updatedAt: reviewedAt,
        })
        .where(
          and(
            eq(organizationJoinRequests.id, requestId),
            eq(organizationJoinRequests.status, 'PENDING'),
          ),
        )
        .returning({
          id: organizationJoinRequests.id,
          status: organizationJoinRequests.status,
          reviewedAt: organizationJoinRequests.reviewedAt,
          reviewNote: organizationJoinRequests.reviewNote,
        });

      if (updated === undefined) {
        throw new ConflictException(JOIN_REQUEST_STATE_CONFLICT_MESSAGE);
      }

      await this.auditLogs.record(tx, {
        actorUserId: auth.userId,
        action: 'JOIN_REQUEST_APPROVED',
        resourceType: 'ORGANIZATION_JOIN_REQUEST',
        resourceId: requestId,
        beforeState: { status: 'PENDING' },
        afterState: {
          status: 'APPROVED',
          assignedRole: membership.role,
        },
      });

      return { request: updated, membership };
    });
  }

  async cancel(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    requestId: string,
  ): Promise<{ request: JoinRequestSummary }> {
    return this.database.db.transaction(async (tx) => {
      const [request] = await tx
        .select({
          id: organizationJoinRequests.id,
          organizationId: organizationJoinRequests.organizationId,
          userId: organizationJoinRequests.userId,
          status: organizationJoinRequests.status,
        })
        .from(organizationJoinRequests)
        .where(eq(organizationJoinRequests.id, requestId))
        .limit(1)
        .for('update');

      if (request === undefined || request.organizationId !== organizationId) {
        throw new NotFoundException(JOIN_REQUEST_NOT_FOUND_MESSAGE);
      }
      if (request.userId !== auth.userId) {
        throw new NotFoundException(JOIN_REQUEST_NOT_FOUND_MESSAGE);
      }
      if (request.status !== 'PENDING') {
        throw new ConflictException(JOIN_REQUEST_STATE_CONFLICT_MESSAGE);
      }

      const now = new Date();
      const [updated] = await tx
        .update(organizationJoinRequests)
        .set({
          status: 'CANCELLED',
          updatedAt: now,
        })
        .where(
          and(
            eq(organizationJoinRequests.id, requestId),
            eq(organizationJoinRequests.status, 'PENDING'),
            eq(organizationJoinRequests.userId, auth.userId),
          ),
        )
        .returning({
          id: organizationJoinRequests.id,
          organizationId: organizationJoinRequests.organizationId,
          status: organizationJoinRequests.status,
          message: organizationJoinRequests.message,
          createdAt: organizationJoinRequests.createdAt,
        });

      if (updated === undefined) {
        throw new ConflictException(JOIN_REQUEST_STATE_CONFLICT_MESSAGE);
      }

      return { request: updated };
    });
  }

  private async loadOrganization(organizationId: string) {
    const [organization] = await this.database.db
      .select({
        id: organizations.id,
        type: organizations.type,
        status: organizations.status,
      })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    return organization;
  }

  private async assertActiveOwnerOrAdmin(
    userId: string,
    organizationId: string,
  ): Promise<void> {
    const organization = await this.loadOrganization(organizationId);
    if (organization === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    const membership = await this.findActiveMembership(userId, organizationId);
    if (membership === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }
    if (
      !canPerformOrganizationAction(
        membership.role,
        ORGANIZATION_ACTIONS.MANAGE_JOIN_REQUESTS,
      )
    ) {
      throw new ForbiddenException(JOIN_REQUEST_FORBIDDEN_MESSAGE);
    }
  }

  private async findActiveMembership(
    userId: string,
    organizationId: string,
    executor: Pick<DatabaseService['db'], 'select'> = this.database.db,
  ): Promise<{ id: string; role: OrganizationMembershipRole } | undefined> {
    const [membership] = await executor
      .select({
        id: memberships.id,
        role: memberships.role,
      })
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
      return undefined;
    }

    return {
      id: membership.id,
      role: membership.role,
    };
  }
}

function isJoinableOrganization(organization: {
  type: string;
  status: string;
}): boolean {
  return organization.status === 'ACTIVE' && organization.type !== 'HOUSEHOLD';
}

function resolvePageSize(limit: number | undefined): number {
  if (limit === undefined || !Number.isInteger(limit) || limit < 1) {
    return ORGANIZATION_JOIN_REQUEST_DEFAULT_PAGE_SIZE;
  }
  return Math.min(limit, ORGANIZATION_JOIN_REQUEST_MAX_PAGE_SIZE);
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 5 && current !== null && typeof current === 'object';
    depth += 1
  ) {
    if ('code' in current && (current as { code?: unknown }).code === '23505') {
      return true;
    }
    current =
      'cause' in current ? (current as { cause?: unknown }).cause : undefined;
  }
  return false;
}
