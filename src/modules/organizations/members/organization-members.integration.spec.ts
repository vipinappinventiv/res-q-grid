import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, inArray } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import type { AppConfig } from '../../../config/env.validation';
import {
  ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import type { DatabaseService } from '../../../database/database.service';
import * as schema from '../../../database/schema';
import { memberships, organizations, users } from '../../../database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import type { AuthenticatedSessionContext } from '../../auth/session-auth.types';
import { OrganizationMembersService } from './organization-members.service';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

const IDS = {
  owner: '0a111111-1111-4111-8111-111111111111',
  admin: '0a111111-1111-4111-8111-111111111112',
  member: '0a111111-1111-4111-8111-111111111113',
  outsider: '0a111111-1111-4111-8111-111111111114',
  activeOrg: '0a222222-2222-4222-8222-222222222221',
  pendingOrg: '0a222222-2222-4222-8222-222222222222',
  suspendedOrg: '0a222222-2222-4222-8222-222222222223',
  rejectedOrg: '0a222222-2222-4222-8222-222222222224',
  otherOrg: '0a222222-2222-4222-8222-222222222225',
  ownerMemActive: '0a333333-3333-4333-8333-333333333331',
  adminMemActive: '0a333333-3333-4333-8333-333333333332',
  memberMemActive: '0a333333-3333-4333-8333-333333333333',
  memberMemInactive: '0a333333-3333-4333-8333-333333333334',
  pendingOwnerMem: '0a333333-3333-4333-8333-333333333335',
  suspendedOwnerMem: '0a333333-3333-4333-8333-333333333336',
  rejectedOwnerMem: '0a333333-3333-4333-8333-333333333337',
  otherOrgOwnerMem: '0a333333-3333-4333-8333-333333333338',
} as const;

const USER_IDS = [IDS.owner, IDS.admin, IDS.member, IDS.outsider] as const;
const ORG_IDS = [
  IDS.activeOrg,
  IDS.pendingOrg,
  IDS.suspendedOrg,
  IDS.rejectedOrg,
  IDS.otherOrg,
] as const;

describe('OrganizationMembersService PostgreSQL integration', () => {
  let client: Sql;
  let db: PostgresJsDatabase<typeof schema>;
  let service: OrganizationMembersService;

  const ownerAuth = authContext(IDS.owner);
  const adminAuth = authContext(IDS.admin);
  const memberAuth = authContext(IDS.member);
  const outsiderAuth = authContext(IDS.outsider);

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

    service = new OrganizationMembersService(
      database,
      config,
      new AuditLogsService(),
    );

    await cleanupMembersIntegrationData(db);
    await seedMembersIntegrationData(db);
  }, 60_000);

  afterAll(async () => {
    if (db) {
      await cleanupMembersIntegrationData(db);
    }
    if (client) {
      await client.end({ timeout: 5 });
    }
  }, 60_000);

  it('lists ACTIVE members for OWNER with contact fields', async () => {
    const result = await service.listMembers(ownerAuth, IDS.activeOrg, {});
    expect(result.items.length).toBeGreaterThanOrEqual(3);
    expect(result.items.every((item) => item.status === 'ACTIVE')).toBe(true);
    const first = result.items[0] as {
      email?: string;
      phone?: string;
      userStatus?: string;
    };
    expect(typeof first.email).toBe('string');
    expect(typeof first.phone).toBe('string');
    expect(typeof first.userStatus).toBe('string');
  });

  it('lists ACTIVE members for MEMBER without contact fields', async () => {
    const result = await service.listMembers(memberAuth, IDS.activeOrg, {});
    expect(result.items.every((item) => item.status === 'ACTIVE')).toBe(true);
    for (const item of result.items) {
      expect(item).not.toHaveProperty('email');
      expect(item).not.toHaveProperty('phone');
      expect(item).not.toHaveProperty('userStatus');
    }
  });

  it('allows OWNER/ADMIN to list INACTIVE history and forbids MEMBER', async () => {
    const ownerHistory = await service.listMembers(ownerAuth, IDS.activeOrg, {
      status: 'INACTIVE',
    });
    expect(ownerHistory.items).toHaveLength(1);
    expect(ownerHistory.items[0]?.membershipId).toBe(IDS.memberMemInactive);
    expect(ownerHistory.items[0]?.status).toBe('INACTIVE');
    expect(typeof (ownerHistory.items[0] as { email?: string }).email).toBe(
      'string',
    );

    const adminHistory = await service.listMembers(adminAuth, IDS.activeOrg, {
      status: 'ALL',
    });
    expect(
      adminHistory.items.some(
        (item) => item.membershipId === IDS.memberMemInactive,
      ),
    ).toBe(true);

    await expect(
      service.listMembers(memberAuth, IDS.activeOrg, { status: 'INACTIVE' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.listMembers(memberAuth, IDS.activeOrg, { status: 'ALL' }),
    ).rejects.toThrow(ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE);
  });

  it('paginates with a signed cursor', async () => {
    const first = await service.listMembers(ownerAuth, IDS.activeOrg, {
      limit: 1,
    });
    expect(first.items).toHaveLength(1);
    expect(first.pagination.hasMore).toBe(true);
    expect(first.pagination.nextCursor).toEqual(expect.any(String));

    const second = await service.listMembers(ownerAuth, IDS.activeOrg, {
      limit: 1,
      cursor: first.pagination.nextCursor!,
    });
    expect(second.items).toHaveLength(1);
    expect(second.items[0]?.membershipId).not.toBe(
      first.items[0]?.membershipId,
    );
  });

  it('rejects non-members and cross-organization membership ids', async () => {
    await expect(
      service.listMembers(outsiderAuth, IDS.activeOrg, {}),
    ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);

    await expect(
      service.getMemberById(ownerAuth, IDS.activeOrg, IDS.otherOrgOwnerMem),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      service.getMemberById(ownerAuth, IDS.otherOrg, IDS.memberMemActive),
    ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
  });

  it('returns ACTIVE detail for MEMBER and INACTIVE detail only for OWNER', async () => {
    const active = await service.getMemberById(
      memberAuth,
      IDS.activeOrg,
      IDS.adminMemActive,
    );
    expect(active).toMatchObject({
      membershipId: IDS.adminMemActive,
      status: 'ACTIVE',
      role: 'ADMIN',
    });
    expect(active).not.toHaveProperty('email');

    await expect(
      service.getMemberById(memberAuth, IDS.activeOrg, IDS.memberMemInactive),
    ).rejects.toThrow(ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE);

    const inactive = await service.getMemberById(
      ownerAuth,
      IDS.activeOrg,
      IDS.memberMemInactive,
    );
    expect(inactive.membershipId).toBe(IDS.memberMemInactive);
    expect(inactive.status).toBe('INACTIVE');
    expect(typeof (inactive as { email?: string }).email).toBe('string');
    expect(typeof (inactive as { phone?: string }).phone).toBe('string');
  });

  it.each([
    ['PENDING_VERIFICATION', IDS.pendingOrg, IDS.pendingOwnerMem],
    ['SUSPENDED', IDS.suspendedOrg, IDS.suspendedOwnerMem],
    ['REJECTED', IDS.rejectedOrg, IDS.rejectedOwnerMem],
  ] as const)(
    'allows list and detail when organization is %s',
    async (_status, organizationId, membershipId) => {
      const listed = await service.listMembers(ownerAuth, organizationId, {});
      expect(
        listed.items.some((item) => item.membershipId === membershipId),
      ).toBe(true);

      const detail = await service.getMemberById(
        ownerAuth,
        organizationId,
        membershipId,
      );
      expect(detail.membershipId).toBe(membershipId);
    },
  );
});

function authContext(userId: string): AuthenticatedSessionContext {
  return {
    userId,
    sessionId: `session-${userId}`,
    user: {
      id: userId,
      fullName: 'Test User',
      email: `${userId}@example.com`,
      phone: '+14155550000',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };
}

async function seedMembersIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  const now = new Date('2026-12-17T12:00:00.000Z');

  await db.insert(users).values([
    {
      id: IDS.owner,
      fullName: 'Members Owner',
      email: 'members.owner@resqgrid.test',
      phone: '+14155553001',
      passwordHash: 'hash-owner',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: IDS.admin,
      fullName: 'Members Admin',
      email: 'members.admin@resqgrid.test',
      phone: '+14155553002',
      passwordHash: 'hash-admin',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: IDS.member,
      fullName: 'Members Member',
      email: 'members.member@resqgrid.test',
      phone: '+14155553003',
      passwordHash: 'hash-member',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: IDS.outsider,
      fullName: 'Members Outsider',
      email: 'members.outsider@resqgrid.test',
      phone: '+14155553004',
      passwordHash: 'hash-outsider',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: now,
      createdAt: now,
      updatedAt: now,
    },
  ]);

  await db.insert(organizations).values([
    {
      id: IDS.activeOrg,
      name: 'Members Active Org',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.owner,
      approvedAt: now,
      approvedByUserId: IDS.owner,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: IDS.pendingOrg,
      name: 'Members Pending Org',
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'PENDING_VERIFICATION',
      createdByUserId: IDS.owner,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: IDS.suspendedOrg,
      name: 'Members Suspended Org',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'SUSPENDED',
      createdByUserId: IDS.owner,
      approvedAt: now,
      approvedByUserId: IDS.owner,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: IDS.rejectedOrg,
      name: 'Members Rejected Org',
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'REJECTED',
      createdByUserId: IDS.owner,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: IDS.otherOrg,
      name: 'Members Other Org',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.owner,
      approvedAt: now,
      approvedByUserId: IDS.owner,
      createdAt: now,
      updatedAt: now,
    },
  ]);

  await db.insert(memberships).values([
    {
      id: IDS.ownerMemActive,
      userId: IDS.owner,
      organizationId: IDS.activeOrg,
      role: 'OWNER',
      status: 'ACTIVE',
      startedAt: new Date('2026-12-17T12:00:00.000Z'),
      createdAt: new Date('2026-12-17T12:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.adminMemActive,
      userId: IDS.admin,
      organizationId: IDS.activeOrg,
      role: 'ADMIN',
      status: 'ACTIVE',
      startedAt: new Date('2026-12-17T11:00:00.000Z'),
      createdAt: new Date('2026-12-17T11:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.memberMemActive,
      userId: IDS.member,
      organizationId: IDS.activeOrg,
      role: 'MEMBER',
      status: 'ACTIVE',
      startedAt: new Date('2026-12-17T10:00:00.000Z'),
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.memberMemInactive,
      userId: IDS.member,
      organizationId: IDS.activeOrg,
      role: 'OPERATOR',
      status: 'INACTIVE',
      startedAt: new Date('2026-12-01T10:00:00.000Z'),
      endedAt: new Date('2026-12-10T10:00:00.000Z'),
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.pendingOwnerMem,
      userId: IDS.owner,
      organizationId: IDS.pendingOrg,
      role: 'OWNER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: IDS.suspendedOwnerMem,
      userId: IDS.owner,
      organizationId: IDS.suspendedOrg,
      role: 'OWNER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: IDS.rejectedOwnerMem,
      userId: IDS.owner,
      organizationId: IDS.rejectedOrg,
      role: 'OWNER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: IDS.otherOrgOwnerMem,
      userId: IDS.owner,
      organizationId: IDS.otherOrg,
      role: 'OWNER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    },
  ]);
}

async function cleanupMembersIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db
    .delete(memberships)
    .where(and(inArray(memberships.organizationId, [...ORG_IDS])));
  await db.delete(organizations).where(inArray(organizations.id, [...ORG_IDS]));
  await db.delete(users).where(inArray(users.id, [...USER_IDS]));
}
