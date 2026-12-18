import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, inArray } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import type { AppConfig } from '../../../config/env.validation';
import {
  JOIN_REQUEST_ALREADY_MEMBER_MESSAGE,
  JOIN_REQUEST_DUPLICATE_PENDING_MESSAGE,
  JOIN_REQUEST_FORBIDDEN_MESSAGE,
  JOIN_REQUEST_NOT_FOUND_MESSAGE,
  JOIN_REQUEST_NOT_JOINABLE_MESSAGE,
  JOIN_REQUEST_ORG_NOT_ACTIVE_MESSAGE,
  JOIN_REQUEST_STATE_CONFLICT_MESSAGE,
} from '../../../constants/messages.constants';
import type { DatabaseService } from '../../../database/database.service';
import * as schema from '../../../database/schema';
import {
  auditLogs,
  memberships,
  organizationJoinRequests,
  organizations,
  users,
} from '../../../database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import type { AuthenticatedSessionContext } from '../../auth/session-auth.types';
import { OrganizationJoinRequestsService } from './organization-join-requests.service';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

const IDS = {
  owner: '0d111111-1111-4111-8111-111111111111',
  admin: '0d111111-1111-4111-8111-111111111112',
  member: '0d111111-1111-4111-8111-111111111113',
  requester: '0d111111-1111-4111-8111-111111111114',
  other: '0d111111-1111-4111-8111-111111111115',
  activeNgo: '0d222222-2222-4222-8222-222222222222',
  pendingNgo: '0d333333-3333-4333-8333-333333333333',
  rejectedNgo: '0d444444-4444-4444-8444-444444444444',
  suspendedNgo: '0d555555-5555-4555-8555-555555555555',
  household: '0d666666-6666-4666-8666-666666666666',
} as const;

const ORG_IDS = [
  IDS.activeNgo,
  IDS.pendingNgo,
  IDS.rejectedNgo,
  IDS.suspendedNgo,
  IDS.household,
] as const;

const USER_IDS = [
  IDS.owner,
  IDS.admin,
  IDS.member,
  IDS.requester,
  IDS.other,
] as const;

describe('OrganizationJoinRequestsService PostgreSQL integration', () => {
  let client: Sql;
  let db: PostgresJsDatabase<typeof schema>;
  let service: OrganizationJoinRequestsService;

  const ownerAuth = authContext(IDS.owner);
  const adminAuth = authContext(IDS.admin);
  const memberAuth = authContext(IDS.member);
  const requesterAuth = authContext(IDS.requester);
  const otherAuth = authContext(IDS.other);

  beforeAll(async () => {
    client = postgres(DATABASE_URL, { max: 10 });
    db = drizzle(client, { schema });

    await client`SELECT 1`;

    const database = { db } as unknown as DatabaseService;
    const config = {
      get: (key: keyof AppConfig) => {
        if (key === 'SEARCH_CURSOR_HMAC_SECRET') {
          return CURSOR_SECRET;
        }
        throw new Error(`Unexpected config key ${String(key)}`);
      },
    } as unknown as ConfigService<AppConfig, true>;

    service = new OrganizationJoinRequestsService(
      database,
      config,
      new AuditLogsService(),
    );

    await cleanupJoinRequestIntegrationData(db);
    await seedJoinRequestIntegrationData(db);
  }, 60_000);

  afterAll(async () => {
    if (db) {
      await cleanupJoinRequestIntegrationData(db);
    }
    if (client) {
      await client.end({ timeout: 5 });
    }
  }, 60_000);

  beforeEach(async () => {
    await db
      .delete(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceType, 'ORGANIZATION_JOIN_REQUEST'),
          inArray(auditLogs.actorUserId, [...USER_IDS]),
        ),
      );
    await db
      .delete(organizationJoinRequests)
      .where(inArray(organizationJoinRequests.organizationId, [...ORG_IDS]));
    await db
      .delete(memberships)
      .where(
        and(
          eq(memberships.organizationId, IDS.activeNgo),
          inArray(memberships.userId, [IDS.requester, IDS.other]),
        ),
      );
  });

  it('submits a join request and lists it for OWNER/ADMIN only', async () => {
    const created = await service.submit(
      requesterAuth,
      IDS.activeNgo,
      'I would like to join.',
    );
    expect(created.request.status).toBe('PENDING');
    expect(created.request.message).toBe('I would like to join.');

    const ownerList = await service.listIncoming(ownerAuth, IDS.activeNgo, {
      status: 'PENDING',
    });
    expect(ownerList.items).toHaveLength(1);
    expect(ownerList.items[0]?.user.id).toBe(IDS.requester);

    const adminList = await service.listIncoming(adminAuth, IDS.activeNgo, {});
    expect(adminList.items).toHaveLength(1);

    await expect(
      service.listIncoming(memberAuth, IDS.activeNgo, {}),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      service.listIncoming(otherAuth, IDS.activeNgo, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects duplicate pending requests and active members', async () => {
    await service.submit(requesterAuth, IDS.activeNgo, null);

    await expect(
      service.submit(requesterAuth, IDS.activeNgo, 'again'),
    ).rejects.toThrow(JOIN_REQUEST_DUPLICATE_PENDING_MESSAGE);

    await db.insert(memberships).values({
      userId: IDS.other,
      organizationId: IDS.activeNgo,
      role: 'MEMBER',
      status: 'ACTIVE',
    });

    await expect(
      service.submit(otherAuth, IDS.activeNgo, 'Hi'),
    ).rejects.toThrow(JOIN_REQUEST_ALREADY_MEMBER_MESSAGE);
  });

  it('rejoins by creating a new ACTIVE membership without touching INACTIVE history', async () => {
    const endedAt = new Date('2026-01-01T00:00:00.000Z');
    const [historical] = await db
      .insert(memberships)
      .values({
        userId: IDS.requester,
        organizationId: IDS.activeNgo,
        role: 'OPERATOR',
        status: 'INACTIVE',
        endedAt,
      })
      .returning({
        id: memberships.id,
        role: memberships.role,
        status: memberships.status,
        endedAt: memberships.endedAt,
      });

    const created = await service.submit(requesterAuth, IDS.activeNgo, null);
    const approved = await service.decide(
      ownerAuth,
      IDS.activeNgo,
      created.request.id,
      {
        decision: 'APPROVE',
        assignedRole: 'MANAGER',
      },
    );

    expect(approved.membership?.status).toBe('ACTIVE');
    expect(approved.membership?.role).toBe('MANAGER');

    const rows = await db
      .select({
        id: memberships.id,
        role: memberships.role,
        status: memberships.status,
        endedAt: memberships.endedAt,
      })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, IDS.requester),
          eq(memberships.organizationId, IDS.activeNgo),
        ),
      );

    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        {
          id: historical.id,
          role: 'OPERATOR',
          status: 'INACTIVE',
          endedAt,
        },
        {
          id: approved.membership!.id,
          role: 'MANAGER',
          status: 'ACTIVE',
          endedAt: null,
        },
      ]),
    );
  });

  it.each([
    [IDS.pendingNgo, JOIN_REQUEST_NOT_JOINABLE_MESSAGE],
    [IDS.rejectedNgo, JOIN_REQUEST_NOT_JOINABLE_MESSAGE],
    [IDS.suspendedNgo, JOIN_REQUEST_NOT_JOINABLE_MESSAGE],
    [IDS.household, JOIN_REQUEST_NOT_JOINABLE_MESSAGE],
  ] as const)(
    'rejects non-joinable organization %s',
    async (organizationId, message) => {
      await expect(
        service.submit(requesterAuth, organizationId, 'Hi'),
      ).rejects.toThrow(message);
    },
  );

  it('approves with role assignment and rejects concurrent state changes', async () => {
    const pending = await service.submit(requesterAuth, IDS.activeNgo, null);

    const approved = await service.decide(
      ownerAuth,
      IDS.activeNgo,
      pending.request.id,
      {
        decision: 'APPROVE',
        assignedRole: 'MANAGER',
        reviewNote: 'Welcome',
      },
    );

    expect(approved.request.status).toBe('APPROVED');
    expect(approved.membership?.role).toBe('MANAGER');
    expect(approved.membership?.status).toBe('ACTIVE');
    expect(typeof approved.membership?.id).toBe('string');

    const activeMemberships = await db
      .select()
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, IDS.requester),
          eq(memberships.organizationId, IDS.activeNgo),
          eq(memberships.status, 'ACTIVE'),
        ),
      );
    expect(activeMemberships).toHaveLength(1);

    const auditRows = await db
      .select({
        action: auditLogs.action,
        resourceId: auditLogs.resourceId,
        beforeState: auditLogs.beforeState,
        afterState: auditLogs.afterState,
        actorUserId: auditLogs.actorUserId,
      })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, pending.request.id),
          eq(auditLogs.action, 'JOIN_REQUEST_APPROVED'),
        ),
      );
    expect(auditRows).toEqual([
      expect.objectContaining({
        action: 'JOIN_REQUEST_APPROVED',
        resourceId: pending.request.id,
        actorUserId: IDS.owner,
        beforeState: { status: 'PENDING' },
        afterState: { status: 'APPROVED', assignedRole: 'MANAGER' },
      }),
    ]);

    await expect(
      service.decide(ownerAuth, IDS.activeNgo, pending.request.id, {
        decision: 'REJECT',
      }),
    ).rejects.toThrow(JOIN_REQUEST_STATE_CONFLICT_MESSAGE);

    const auditAfterConflict = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(eq(auditLogs.resourceId, pending.request.id));
    expect(auditAfterConflict).toHaveLength(1);
  });

  it('forbids ADMIN from assigning ADMIN and lower roles from deciding', async () => {
    const pending = await service.submit(requesterAuth, IDS.activeNgo, null);

    await expect(
      service.decide(adminAuth, IDS.activeNgo, pending.request.id, {
        decision: 'APPROVE',
        assignedRole: 'ADMIN',
      }),
    ).rejects.toThrow(JOIN_REQUEST_FORBIDDEN_MESSAGE);

    await expect(
      service.decide(memberAuth, IDS.activeNgo, pending.request.id, {
        decision: 'APPROVE',
        assignedRole: 'MEMBER',
      }),
    ).rejects.toThrow(JOIN_REQUEST_FORBIDDEN_MESSAGE);

    const rejected = await service.decide(
      adminAuth,
      IDS.activeNgo,
      pending.request.id,
      {
        decision: 'REJECT',
        reviewNote: 'Not now',
      },
    );
    expect(rejected.request.status).toBe('REJECTED');
    expect(rejected.membership).toBeUndefined();

    const rejectAudits = await db
      .select({
        action: auditLogs.action,
        afterState: auditLogs.afterState,
        actorUserId: auditLogs.actorUserId,
      })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, pending.request.id),
          eq(auditLogs.action, 'JOIN_REQUEST_REJECTED'),
        ),
      );
    expect(rejectAudits).toEqual([
      expect.objectContaining({
        action: 'JOIN_REQUEST_REJECTED',
        actorUserId: IDS.admin,
        afterState: { status: 'REJECTED' },
      }),
    ]);

    const forbiddenAudits = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(eq(auditLogs.action, 'JOIN_REQUEST_APPROVED'));
    expect(forbiddenAudits).toEqual([]);
  });

  it('rolls back join approve when audit insertion fails (real PostgreSQL)', async () => {
    const pending = await service.submit(requesterAuth, IDS.activeNgo, null);
    const database = { db } as unknown as DatabaseService;
    const config = {
      get: (key: keyof AppConfig) => {
        if (key === 'SEARCH_CURSOR_HMAC_SECRET') {
          return CURSOR_SECRET;
        }
        throw new Error(`Unexpected config key ${String(key)}`);
      },
    } as unknown as ConfigService<AppConfig, true>;
    const failingAuditLogs = new AuditLogsService();
    jest
      .spyOn(failingAuditLogs, 'record')
      .mockRejectedValue(new Error('audit insert failed'));
    const failingService = new OrganizationJoinRequestsService(
      database,
      config,
      failingAuditLogs,
    );

    await expect(
      failingService.decide(ownerAuth, IDS.activeNgo, pending.request.id, {
        decision: 'APPROVE',
        assignedRole: 'MEMBER',
      }),
    ).rejects.toThrow('audit insert failed');

    const [requestRow] = await db
      .select({ status: organizationJoinRequests.status })
      .from(organizationJoinRequests)
      .where(eq(organizationJoinRequests.id, pending.request.id))
      .limit(1);
    expect(requestRow?.status).toBe('PENDING');

    const membershipRows = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, IDS.requester),
          eq(memberships.organizationId, IDS.activeNgo),
          eq(memberships.status, 'ACTIVE'),
        ),
      );
    expect(membershipRows).toEqual([]);

    const auditRows = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(eq(auditLogs.resourceId, pending.request.id));
    expect(auditRows).toEqual([]);
  });

  it('cancels only the requester pending request', async () => {
    const pending = await service.submit(requesterAuth, IDS.activeNgo, 'Hi');

    await expect(
      service.cancel(otherAuth, IDS.activeNgo, pending.request.id),
    ).rejects.toThrow(JOIN_REQUEST_NOT_FOUND_MESSAGE);

    const cancelled = await service.cancel(
      requesterAuth,
      IDS.activeNgo,
      pending.request.id,
    );
    expect(cancelled.request.status).toBe('CANCELLED');

    await expect(
      service.cancel(requesterAuth, IDS.activeNgo, pending.request.id),
    ).rejects.toThrow(JOIN_REQUEST_STATE_CONFLICT_MESSAGE);

    const again = await service.submit(requesterAuth, IDS.activeNgo, 'Retry');
    expect(again.request.status).toBe('PENDING');
  });

  it('lists only the authenticated user requests for mine endpoint', async () => {
    await service.submit(requesterAuth, IDS.activeNgo, 'Mine');
    await service.submit(otherAuth, IDS.activeNgo, 'Other');

    const mine = await service.listMine(requesterAuth, { status: 'PENDING' });
    expect(
      mine.items.every((item) => item.organization.id === IDS.activeNgo),
    ).toBe(true);
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]?.message).toBe('Mine');
  });

  it('paginates incoming requests with a signed cursor', async () => {
    for (let index = 0; index < 3; index += 1) {
      await db.insert(organizationJoinRequests).values({
        organizationId: IDS.activeNgo,
        userId: IDS.requester,
        message: `msg-${index}`,
        status: index === 0 ? 'PENDING' : 'CANCELLED',
      });
      // Separate users for multiple PENDING would violate unique index; use history rows.
    }
    await db.insert(users).values({
      id: '0d111111-1111-4111-8111-111111111116',
      fullName: 'Pager Two',
      email: 'join-req-page-2@resqgrid.test',
      phone: '+919998000216',
      passwordHash: 'hash',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    await db.insert(users).values({
      id: '0d111111-1111-4111-8111-111111111117',
      fullName: 'Pager Three',
      email: 'join-req-page-3@resqgrid.test',
      phone: '+919998000217',
      passwordHash: 'hash',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    await db.insert(organizationJoinRequests).values([
      {
        organizationId: IDS.activeNgo,
        userId: '0d111111-1111-4111-8111-111111111116',
        message: 'page-2',
        status: 'PENDING',
      },
      {
        organizationId: IDS.activeNgo,
        userId: '0d111111-1111-4111-8111-111111111117',
        message: 'page-3',
        status: 'PENDING',
      },
    ]);

    const firstPage = await service.listIncoming(ownerAuth, IDS.activeNgo, {
      status: 'PENDING',
      limit: 2,
    });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.pagination.hasMore).toBe(true);
    expect(firstPage.pagination.nextCursor).toEqual(expect.any(String));

    const secondPage = await service.listIncoming(ownerAuth, IDS.activeNgo, {
      status: 'PENDING',
      limit: 2,
      cursor: firstPage.pagination.nextCursor!,
    });
    expect(secondPage.items.length).toBeGreaterThanOrEqual(1);
    expect(
      secondPage.items.every(
        (item) => !firstPage.items.some((first) => first.id === item.id),
      ),
    ).toBe(true);

    await db
      .delete(organizationJoinRequests)
      .where(
        inArray(organizationJoinRequests.userId, [
          '0d111111-1111-4111-8111-111111111116',
          '0d111111-1111-4111-8111-111111111117',
        ]),
      );
    await db
      .delete(users)
      .where(
        inArray(users.id, [
          '0d111111-1111-4111-8111-111111111116',
          '0d111111-1111-4111-8111-111111111117',
        ]),
      );
  });

  it('keeps request PENDING when approving an already ACTIVE requester', async () => {
    const [pending] = await db
      .insert(organizationJoinRequests)
      .values({
        organizationId: IDS.activeNgo,
        userId: IDS.requester,
        message: 'Already member',
        status: 'PENDING',
      })
      .returning({ id: organizationJoinRequests.id });

    await db.insert(memberships).values({
      userId: IDS.requester,
      organizationId: IDS.activeNgo,
      role: 'MEMBER',
      status: 'ACTIVE',
    });

    await expect(
      service.decide(ownerAuth, IDS.activeNgo, pending.id, {
        decision: 'APPROVE',
        assignedRole: 'MANAGER',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    const [request] = await db
      .select({ status: organizationJoinRequests.status })
      .from(organizationJoinRequests)
      .where(eq(organizationJoinRequests.id, pending.id));
    expect(request?.status).toBe('PENDING');

    const activeMemberships = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, IDS.requester),
          eq(memberships.organizationId, IDS.activeNgo),
          eq(memberships.status, 'ACTIVE'),
        ),
      );
    expect(activeMemberships).toHaveLength(1);

    const rejected = await service.decide(
      ownerAuth,
      IDS.activeNgo,
      pending.id,
      {
        decision: 'REJECT',
        reviewNote: 'Already a member',
      },
    );
    expect(rejected.request.status).toBe('REJECTED');
  });

  it('returns 404 for cross-organization decide and cancel without mutating data', async () => {
    const pending = await service.submit(requesterAuth, IDS.activeNgo, 'IDOR');

    await expect(
      service.decide(ownerAuth, IDS.pendingNgo, pending.request.id, {
        decision: 'APPROVE',
        assignedRole: 'MEMBER',
      }),
    ).rejects.toThrow(JOIN_REQUEST_NOT_FOUND_MESSAGE);

    await expect(
      service.cancel(requesterAuth, IDS.pendingNgo, pending.request.id),
    ).rejects.toThrow(JOIN_REQUEST_NOT_FOUND_MESSAGE);

    const [request] = await db
      .select({
        status: organizationJoinRequests.status,
        organizationId: organizationJoinRequests.organizationId,
      })
      .from(organizationJoinRequests)
      .where(eq(organizationJoinRequests.id, pending.request.id));
    expect(request).toEqual({
      status: 'PENDING',
      organizationId: IDS.activeNgo,
    });

    const activeMemberships = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, IDS.requester),
          eq(memberships.organizationId, IDS.activeNgo),
          eq(memberships.status, 'ACTIVE'),
        ),
      );
    expect(activeMemberships).toHaveLength(0);
  });

  it('serializes concurrent submit against approve for the same user/org pair', async () => {
    const pending = await service.submit(requesterAuth, IDS.activeNgo, null);

    const results = await Promise.allSettled([
      service.decide(ownerAuth, IDS.activeNgo, pending.request.id, {
        decision: 'APPROVE',
        assignedRole: 'MEMBER',
      }),
      service.submit(requesterAuth, IDS.activeNgo, 'late race'),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    expect(rejected.length).toBeGreaterThanOrEqual(1);

    const activeMemberships = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, IDS.requester),
          eq(memberships.organizationId, IDS.activeNgo),
          eq(memberships.status, 'ACTIVE'),
        ),
      );
    expect(activeMemberships).toHaveLength(1);

    const pendingRows = await db
      .select({ id: organizationJoinRequests.id })
      .from(organizationJoinRequests)
      .where(
        and(
          eq(organizationJoinRequests.userId, IDS.requester),
          eq(organizationJoinRequests.organizationId, IDS.activeNgo),
          eq(organizationJoinRequests.status, 'PENDING'),
        ),
      );
    expect(pendingRows).toHaveLength(0);
  });

  it('allows only one of two simultaneous approvals to succeed', async () => {
    const pending = await service.submit(requesterAuth, IDS.activeNgo, null);

    const results = await Promise.allSettled([
      service.decide(ownerAuth, IDS.activeNgo, pending.request.id, {
        decision: 'APPROVE',
        assignedRole: 'MEMBER',
      }),
      service.decide(adminAuth, IDS.activeNgo, pending.request.id, {
        decision: 'APPROVE',
        assignedRole: 'MANAGER',
      }),
    ]);

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);

    const [request] = await db
      .select({ status: organizationJoinRequests.status })
      .from(organizationJoinRequests)
      .where(eq(organizationJoinRequests.id, pending.request.id));
    expect(request?.status).toBe('APPROVED');

    const activeMemberships = await db
      .select({ id: memberships.id, role: memberships.role })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, IDS.requester),
          eq(memberships.organizationId, IDS.activeNgo),
          eq(memberships.status, 'ACTIVE'),
        ),
      );
    expect(activeMemberships).toHaveLength(1);
  });

  it('allows only one winner for concurrent approve and cancel', async () => {
    const pending = await service.submit(requesterAuth, IDS.activeNgo, null);

    const results = await Promise.allSettled([
      service.decide(ownerAuth, IDS.activeNgo, pending.request.id, {
        decision: 'APPROVE',
        assignedRole: 'MEMBER',
      }),
      service.cancel(requesterAuth, IDS.activeNgo, pending.request.id),
    ]);

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);

    const [request] = await db
      .select({ status: organizationJoinRequests.status })
      .from(organizationJoinRequests)
      .where(eq(organizationJoinRequests.id, pending.request.id));
    expect(['APPROVED', 'CANCELLED']).toContain(request?.status);

    const activeMemberships = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, IDS.requester),
          eq(memberships.organizationId, IDS.activeNgo),
          eq(memberships.status, 'ACTIVE'),
        ),
      );
    expect(activeMemberships).toHaveLength(
      request?.status === 'APPROVED' ? 1 : 0,
    );
  });

  it('allows only one winner for concurrent approve and reject', async () => {
    const pending = await service.submit(requesterAuth, IDS.activeNgo, null);

    const results = await Promise.allSettled([
      service.decide(ownerAuth, IDS.activeNgo, pending.request.id, {
        decision: 'APPROVE',
        assignedRole: 'MEMBER',
      }),
      service.decide(adminAuth, IDS.activeNgo, pending.request.id, {
        decision: 'REJECT',
        reviewNote: 'No',
      }),
    ]);

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);

    const [request] = await db
      .select({ status: organizationJoinRequests.status })
      .from(organizationJoinRequests)
      .where(eq(organizationJoinRequests.id, pending.request.id));
    expect(['APPROVED', 'REJECTED']).toContain(request?.status);

    const activeMemberships = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, IDS.requester),
          eq(memberships.organizationId, IDS.activeNgo),
          eq(memberships.status, 'ACTIVE'),
        ),
      );
    expect(activeMemberships).toHaveLength(
      request?.status === 'APPROVED' ? 1 : 0,
    );
  });

  it('rolls back membership when approval fails after membership insert', async () => {
    const pending = await service.submit(requesterAuth, IDS.activeNgo, null);
    service.afterApproveMembershipInsert = () => {
      throw new Error('forced rollback after membership insert');
    };

    try {
      await expect(
        service.decide(ownerAuth, IDS.activeNgo, pending.request.id, {
          decision: 'APPROVE',
          assignedRole: 'MEMBER',
        }),
      ).rejects.toThrow('forced rollback after membership insert');
    } finally {
      service.afterApproveMembershipInsert = undefined;
    }

    const [request] = await db
      .select({ status: organizationJoinRequests.status })
      .from(organizationJoinRequests)
      .where(eq(organizationJoinRequests.id, pending.request.id));
    expect(request?.status).toBe('PENDING');

    const activeMemberships = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, IDS.requester),
          eq(memberships.organizationId, IDS.activeNgo),
          eq(memberships.status, 'ACTIVE'),
        ),
      );
    expect(activeMemberships).toHaveLength(0);
  });

  it.each([['SUSPENDED'], ['REJECTED']] as const)(
    'rejects APPROVE with 409 after organization becomes %s, leaving rows unchanged',
    async (nextStatus) => {
      const pending = await service.submit(requesterAuth, IDS.activeNgo, null);

      await db
        .update(organizations)
        .set({ status: nextStatus, updatedAt: new Date() })
        .where(eq(organizations.id, IDS.activeNgo));

      try {
        await expect(
          service.decide(ownerAuth, IDS.activeNgo, pending.request.id, {
            decision: 'APPROVE',
            assignedRole: 'MEMBER',
          }),
        ).rejects.toThrow(JOIN_REQUEST_ORG_NOT_ACTIVE_MESSAGE);

        const [request] = await db
          .select({ status: organizationJoinRequests.status })
          .from(organizationJoinRequests)
          .where(eq(organizationJoinRequests.id, pending.request.id));
        expect(request?.status).toBe('PENDING');

        const activeMemberships = await db
          .select({ id: memberships.id })
          .from(memberships)
          .where(
            and(
              eq(memberships.userId, IDS.requester),
              eq(memberships.organizationId, IDS.activeNgo),
              eq(memberships.status, 'ACTIVE'),
            ),
          );
        expect(activeMemberships).toHaveLength(0);
      } finally {
        await db
          .update(organizations)
          .set({ status: 'ACTIVE', updatedAt: new Date() })
          .where(eq(organizations.id, IDS.activeNgo));
      }
    },
  );

  it('rejects APPROVE when organization is PENDING_VERIFICATION without mutating rows', async () => {
    const [pending] = await db
      .insert(organizationJoinRequests)
      .values({
        organizationId: IDS.pendingNgo,
        userId: IDS.requester,
        message: 'Pre-existing pending',
        status: 'PENDING',
      })
      .returning({ id: organizationJoinRequests.id });

    await expect(
      service.decide(ownerAuth, IDS.pendingNgo, pending.id, {
        decision: 'APPROVE',
        assignedRole: 'MEMBER',
      }),
    ).rejects.toThrow(JOIN_REQUEST_ORG_NOT_ACTIVE_MESSAGE);

    const [request] = await db
      .select({ status: organizationJoinRequests.status })
      .from(organizationJoinRequests)
      .where(eq(organizationJoinRequests.id, pending.id));
    expect(request?.status).toBe('PENDING');

    const activeMemberships = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, IDS.requester),
          eq(memberships.organizationId, IDS.pendingNgo),
          eq(memberships.status, 'ACTIVE'),
        ),
      );
    expect(activeMemberships).toHaveLength(0);
  });

  it.each([
    [IDS.suspendedNgo, 'SUSPENDED'],
    [IDS.rejectedNgo, 'REJECTED'],
  ] as const)(
    'still allows REJECT when organization is %s',
    async (organizationId) => {
      const [pending] = await db
        .insert(organizationJoinRequests)
        .values({
          organizationId,
          userId: IDS.requester,
          message: 'Reject while inactive org',
          status: 'PENDING',
        })
        .returning({ id: organizationJoinRequests.id });

      const rejected = await service.decide(
        ownerAuth,
        organizationId,
        pending.id,
        {
          decision: 'REJECT',
          reviewNote: 'Closed',
        },
      );

      expect(rejected.request.status).toBe('REJECTED');
      expect(rejected.membership).toBeUndefined();

      const activeMemberships = await db
        .select({ id: memberships.id })
        .from(memberships)
        .where(
          and(
            eq(memberships.userId, IDS.requester),
            eq(memberships.organizationId, organizationId),
            eq(memberships.status, 'ACTIVE'),
          ),
        );
      expect(activeMemberships).toHaveLength(0);
    },
  );

  it.each([['SUSPENDED'], ['REJECTED']] as const)(
    'serializes concurrent join approval against organization becoming %s',
    async (nextStatus) => {
      const pending = await service.submit(requesterAuth, IDS.activeNgo, null);

      let releaseLifecycleHold!: () => void;
      const lifecycleHold = new Promise<void>((resolve) => {
        releaseLifecycleHold = resolve;
      });
      let markLifecycleLocked!: () => void;
      const lifecycleLocked = new Promise<void>((resolve) => {
        markLifecycleLocked = resolve;
      });

      const lifecyclePromise = db.transaction(async (tx) => {
        await tx
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, IDS.activeNgo))
          .limit(1)
          .for('update');
        markLifecycleLocked();
        await lifecycleHold;
        await tx
          .update(organizations)
          .set({ status: nextStatus, updatedAt: new Date() })
          .where(eq(organizations.id, IDS.activeNgo));
      });

      try {
        await lifecycleLocked;

        const approvePromise = service.decide(
          ownerAuth,
          IDS.activeNgo,
          pending.request.id,
          {
            decision: 'APPROVE',
            assignedRole: 'MEMBER',
          },
        );

        // Approve waits on the organization row lock held by the lifecycle tx.
        await new Promise((resolve) => setTimeout(resolve, 100));
        releaseLifecycleHold();

        await expect(approvePromise).rejects.toThrow(
          JOIN_REQUEST_ORG_NOT_ACTIVE_MESSAGE,
        );
        await lifecyclePromise;

        const [request] = await db
          .select({ status: organizationJoinRequests.status })
          .from(organizationJoinRequests)
          .where(eq(organizationJoinRequests.id, pending.request.id));
        expect(request?.status).toBe('PENDING');

        const activeMemberships = await db
          .select({ id: memberships.id })
          .from(memberships)
          .where(
            and(
              eq(memberships.userId, IDS.requester),
              eq(memberships.organizationId, IDS.activeNgo),
              eq(memberships.status, 'ACTIVE'),
            ),
          );
        expect(activeMemberships).toHaveLength(0);
      } finally {
        await lifecyclePromise.catch(() => undefined);
        await db
          .update(organizations)
          .set({ status: 'ACTIVE', updatedAt: new Date() })
          .where(eq(organizations.id, IDS.activeNgo));
      }
    },
  );

  it('lets APPROVE finish when it holds the organization lock before suspension', async () => {
    const pending = await service.submit(requesterAuth, IDS.activeNgo, null);

    let releaseApproveHold!: () => void;
    const approveHold = new Promise<void>((resolve) => {
      releaseApproveHold = resolve;
    });
    let markApprovePastOrgLock!: () => void;
    const approvePastOrgLock = new Promise<void>((resolve) => {
      markApprovePastOrgLock = resolve;
    });

    service.afterApproveMembershipInsert = async () => {
      markApprovePastOrgLock();
      await approveHold;
    };

    const approvePromise = service.decide(
      ownerAuth,
      IDS.activeNgo,
      pending.request.id,
      {
        decision: 'APPROVE',
        assignedRole: 'MEMBER',
      },
    );

    try {
      await approvePastOrgLock;

      const suspendPromise = db.transaction(async (tx) => {
        await tx
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, IDS.activeNgo))
          .limit(1)
          .for('update');
        await tx
          .update(organizations)
          .set({ status: 'SUSPENDED', updatedAt: new Date() })
          .where(eq(organizations.id, IDS.activeNgo));
      });

      await new Promise((resolve) => setTimeout(resolve, 100));
      releaseApproveHold();

      const approved = await approvePromise;
      expect(approved.request.status).toBe('APPROVED');
      expect(approved.membership?.status).toBe('ACTIVE');

      await suspendPromise;

      const [org] = await db
        .select({ status: organizations.status })
        .from(organizations)
        .where(eq(organizations.id, IDS.activeNgo));
      expect(org?.status).toBe('SUSPENDED');
    } finally {
      service.afterApproveMembershipInsert = undefined;
      releaseApproveHold?.();
      await db
        .update(organizations)
        .set({ status: 'ACTIVE', updatedAt: new Date() })
        .where(eq(organizations.id, IDS.activeNgo));
    }
  });
});

function authContext(userId: string): AuthenticatedSessionContext {
  return {
    userId,
    sessionId: `session-${userId}`,
    user: {
      id: userId,
      fullName: 'Join Request User',
      email: `${userId}@resqgrid.test`,
      phone: '+919998000000',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };
}

async function seedJoinRequestIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db.insert(users).values([
    {
      id: IDS.owner,
      fullName: 'Owner User',
      email: 'join-req-owner@resqgrid.test',
      phone: '+919998000211',
      passwordHash: 'hash',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      id: IDS.admin,
      fullName: 'Admin User',
      email: 'join-req-admin@resqgrid.test',
      phone: '+919998000212',
      passwordHash: 'hash',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      id: IDS.member,
      fullName: 'Member User',
      email: 'join-req-member@resqgrid.test',
      phone: '+919998000213',
      passwordHash: 'hash',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      id: IDS.requester,
      fullName: 'Requester User',
      email: 'join-req-requester@resqgrid.test',
      phone: '+919998000214',
      passwordHash: 'hash',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      id: IDS.other,
      fullName: 'Other User',
      email: 'join-req-other@resqgrid.test',
      phone: '+919998000215',
      passwordHash: 'hash',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  ]);

  await db.insert(organizations).values([
    {
      id: IDS.activeNgo,
      name: 'Joinable NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.owner,
      approvedAt: new Date('2026-01-02T00:00:00.000Z'),
      approvedByUserId: IDS.owner,
    },
    {
      id: IDS.pendingNgo,
      name: 'Pending NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'PENDING_VERIFICATION',
      createdByUserId: IDS.owner,
    },
    {
      id: IDS.rejectedNgo,
      name: 'Rejected NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'REJECTED',
      createdByUserId: IDS.owner,
    },
    {
      id: IDS.suspendedNgo,
      name: 'Suspended NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'SUSPENDED',
      createdByUserId: IDS.owner,
      approvedAt: new Date('2026-01-02T00:00:00.000Z'),
      approvedByUserId: IDS.owner,
    },
    {
      id: IDS.household,
      name: 'Household Org',
      type: 'HOUSEHOLD',
      capability: 'DONATE',
      status: 'ACTIVE',
      createdByUserId: IDS.owner,
    },
  ]);

  await db.insert(memberships).values([
    {
      userId: IDS.owner,
      organizationId: IDS.activeNgo,
      role: 'OWNER',
      status: 'ACTIVE',
    },
    {
      userId: IDS.admin,
      organizationId: IDS.activeNgo,
      role: 'ADMIN',
      status: 'ACTIVE',
    },
    {
      userId: IDS.member,
      organizationId: IDS.activeNgo,
      role: 'MEMBER',
      status: 'ACTIVE',
    },
    {
      userId: IDS.owner,
      organizationId: IDS.suspendedNgo,
      role: 'OWNER',
      status: 'ACTIVE',
    },
    {
      userId: IDS.owner,
      organizationId: IDS.rejectedNgo,
      role: 'OWNER',
      status: 'ACTIVE',
    },
    {
      userId: IDS.owner,
      organizationId: IDS.pendingNgo,
      role: 'OWNER',
      status: 'ACTIVE',
    },
  ]);
}

async function cleanupJoinRequestIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  const pagerUserIds = [
    '0d111111-1111-4111-8111-111111111116',
    '0d111111-1111-4111-8111-111111111117',
  ] as const;
  const allUserIds = [...USER_IDS, ...pagerUserIds];

  await db
    .delete(auditLogs)
    .where(
      and(
        eq(auditLogs.resourceType, 'ORGANIZATION_JOIN_REQUEST'),
        inArray(auditLogs.actorUserId, [...allUserIds]),
      ),
    );
  await db
    .delete(organizationJoinRequests)
    .where(inArray(organizationJoinRequests.organizationId, [...ORG_IDS]));
  await db
    .delete(organizationJoinRequests)
    .where(inArray(organizationJoinRequests.userId, [...allUserIds]));
  await db
    .delete(memberships)
    .where(inArray(memberships.organizationId, [...ORG_IDS]));
  await db
    .delete(memberships)
    .where(inArray(memberships.userId, [...allUserIds]));
  await db.delete(organizations).where(inArray(organizations.id, [...ORG_IDS]));
  await db.delete(users).where(inArray(users.id, [...allUserIds]));
}
