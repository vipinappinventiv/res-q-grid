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
  ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE,
  ORGANIZATION_MEMBERS_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_MEMBER_SELF_REMOVE_FORBIDDEN_MESSAGE,
  ORGANIZATION_MEMBER_SELF_ROLE_FORBIDDEN_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  ORGANIZATION_OWNER_LEAVE_CONFLICT_MESSAGE,
} from '../../../constants/messages.constants';
import type { DatabaseService } from '../../../database/database.service';
import * as schema from '../../../database/schema';
import {
  auditLogs,
  memberships,
  organizations,
  users,
} from '../../../database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import type { AuthenticatedSessionContext } from '../../auth/session-auth.types';
import { OrganizationMembersService } from './organization-members.service';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

const IDS = {
  owner: '0b111111-1111-4111-8111-111111111111',
  owner2: '0b111111-1111-4111-8111-111111111112',
  admin: '0b111111-1111-4111-8111-111111111113',
  manager: '0b111111-1111-4111-8111-111111111114',
  operator: '0b111111-1111-4111-8111-111111111115',
  member: '0b111111-1111-4111-8111-111111111116',
  outsider: '0b111111-1111-4111-8111-111111111117',
  superAdminLike: '0b111111-1111-4111-8111-111111111118',
  activeOrg: '0b222222-2222-4222-8222-222222222221',
  dualOwnerOrg: '0b222222-2222-4222-8222-222222222222',
  pendingOrg: '0b222222-2222-4222-8222-222222222223',
  suspendedOrg: '0b222222-2222-4222-8222-222222222224',
  rejectedOrg: '0b222222-2222-4222-8222-222222222225',
  otherOrg: '0b222222-2222-4222-8222-222222222226',
  ownerMem: '0b333333-3333-4333-8333-333333333331',
  adminMem: '0b333333-3333-4333-8333-333333333332',
  managerMem: '0b333333-3333-4333-8333-333333333333',
  operatorMem: '0b333333-3333-4333-8333-333333333334',
  memberMem: '0b333333-3333-4333-8333-333333333335',
  memberMemInactive: '0b333333-3333-4333-8333-333333333336',
  dualOwnerMem: '0b333333-3333-4333-8333-333333333337',
  dualOwner2Mem: '0b333333-3333-4333-8333-333333333338',
  pendingOwnerMem: '0b333333-3333-4333-8333-333333333339',
  pendingMemberMem: '0b333333-3333-4333-8333-33333333333a',
  suspendedOwnerMem: '0b333333-3333-4333-8333-33333333333b',
  suspendedMemberMem: '0b333333-3333-4333-8333-33333333333c',
  rejectedOwnerMem: '0b333333-3333-4333-8333-33333333333d',
  rejectedMemberMem: '0b333333-3333-4333-8333-33333333333e',
  otherOwnerMem: '0b333333-3333-4333-8333-33333333333f',
} as const;

const USER_IDS = [
  IDS.owner,
  IDS.owner2,
  IDS.admin,
  IDS.manager,
  IDS.operator,
  IDS.member,
  IDS.outsider,
  IDS.superAdminLike,
] as const;

const ORG_IDS = [
  IDS.activeOrg,
  IDS.dualOwnerOrg,
  IDS.pendingOrg,
  IDS.suspendedOrg,
  IDS.rejectedOrg,
  IDS.otherOrg,
] as const;

describe('OrganizationMembersService mutations PostgreSQL integration', () => {
  let client: Sql;
  let db: PostgresJsDatabase<typeof schema>;
  let service: OrganizationMembersService;
  let auditLogsService: AuditLogsService;

  const ownerAuth = authContext(IDS.owner);
  const owner2Auth = authContext(IDS.owner2);
  const adminAuth = authContext(IDS.admin);
  const managerAuth = authContext(IDS.manager);
  const operatorAuth = authContext(IDS.operator);
  const memberAuth = authContext(IDS.member);
  const outsiderAuth = authContext(IDS.outsider);
  const superAdminAuth = authContext(IDS.superAdminLike, 'SUPER_ADMIN');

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

    auditLogsService = new AuditLogsService();
    service = new OrganizationMembersService(
      database,
      config,
      auditLogsService,
    );
  }, 60_000);

  beforeEach(async () => {
    await cleanupMutationIntegrationData(db);
    await seedMutationIntegrationData(db);
  }, 60_000);

  afterAll(async () => {
    if (db) {
      await cleanupMutationIntegrationData(db);
    }
    if (client) {
      await client.end({ timeout: 5 });
    }
  }, 60_000);

  describe('leave', () => {
    it.each([
      ['MEMBER', memberAuth, IDS.memberMem],
      ['MANAGER', managerAuth, IDS.managerMem],
      ['OPERATOR', operatorAuth, IDS.operatorMem],
    ] as const)('allows %s to leave', async (_role, auth, membershipId) => {
      const result = await service.leave(auth, IDS.activeOrg);

      expect(result.membershipId).toBe(membershipId);
      expect(result.status).toBe('INACTIVE');
      expect(result.endedAt).toEqual(expect.any(Date));

      const row = await loadMembership(db, membershipId);
      expect(row?.status).toBe('INACTIVE');
      expect(row?.endedAt).toEqual(expect.any(Date));
    });

    it('forbids OWNER leave with 409', async () => {
      await expect(service.leave(ownerAuth, IDS.activeOrg)).rejects.toThrow(
        ORGANIZATION_OWNER_LEAVE_CONFLICT_MESSAGE,
      );
      await expect(
        service.leave(ownerAuth, IDS.activeOrg),
      ).rejects.toBeInstanceOf(ConflictException);

      const row = await loadMembership(db, IDS.ownerMem);
      expect(row?.status).toBe('ACTIVE');
      expect(row?.endedAt).toBeNull();
    });

    it('returns 404 for already INACTIVE membership and non-members', async () => {
      await service.leave(memberAuth, IDS.activeOrg);

      await expect(service.leave(memberAuth, IDS.activeOrg)).rejects.toThrow(
        ORGANIZATION_NOT_FOUND_MESSAGE,
      );
      await expect(
        service.leave(outsiderAuth, IDS.activeOrg),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it.each([
      [IDS.pendingOrg, IDS.pendingMemberMem],
      [IDS.suspendedOrg, IDS.suspendedMemberMem],
      [IDS.rejectedOrg, IDS.rejectedMemberMem],
    ] as const)(
      'allows non-OWNER leave when organization is not ACTIVE (%s)',
      async (organizationId, membershipId) => {
        const result = await service.leave(memberAuth, organizationId);
        expect(result.membershipId).toBe(membershipId);
        expect(result.status).toBe('INACTIVE');
      },
    );

    it('records MEMBERSHIP_LEFT and preserves prior membership history', async () => {
      const beforeInactive = await loadMembership(db, IDS.memberMemInactive);
      const countBefore = await countOrgMemberships(db, IDS.activeOrg);

      await service.leave(memberAuth, IDS.activeOrg);

      expect(await countOrgMemberships(db, IDS.activeOrg)).toBe(countBefore);

      const afterInactive = await loadMembership(db, IDS.memberMemInactive);
      expect(afterInactive).toEqual(beforeInactive);

      const [audit] = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.action, 'MEMBERSHIP_LEFT'),
            eq(auditLogs.resourceId, IDS.memberMem),
          ),
        );
      expect(audit?.actorUserId).toBe(IDS.member);
      expect(audit?.resourceType).toBe('MEMBERSHIP');
      expect(audit?.resourceId).toBe(IDS.memberMem);
      expect(audit?.beforeState).toEqual({ status: 'ACTIVE', role: 'MEMBER' });
      expect(audit?.afterState).toEqual({ status: 'INACTIVE', role: 'MEMBER' });
      expect(audit?.metadata).toEqual({ organizationId: IDS.activeOrg });
    });

    it('rolls back leave when audit insertion fails', async () => {
      const failing = failingMembersService(db);
      await expect(failing.leave(memberAuth, IDS.activeOrg)).rejects.toThrow(
        'audit insert failed',
      );

      const row = await loadMembership(db, IDS.memberMem);
      expect(row?.status).toBe('ACTIVE');
      expect(row?.endedAt).toBeNull();
    });
  });

  describe('remove', () => {
    it.each([
      ['ADMIN', IDS.adminMem],
      ['MANAGER', IDS.managerMem],
      ['OPERATOR', IDS.operatorMem],
      ['MEMBER', IDS.memberMem],
    ] as const)('allows OWNER to remove %s', async (_role, membershipId) => {
      const result = await service.removeMember(
        ownerAuth,
        IDS.activeOrg,
        membershipId,
      );
      expect(result.membershipId).toBe(membershipId);
      expect(result.status).toBe('INACTIVE');
      expect((await loadMembership(db, membershipId))?.status).toBe('INACTIVE');
    });

    it.each([
      ['MANAGER', IDS.managerMem],
      ['OPERATOR', IDS.operatorMem],
      ['MEMBER', IDS.memberMem],
    ] as const)('allows ADMIN to remove %s', async (_role, membershipId) => {
      const result = await service.removeMember(
        adminAuth,
        IDS.activeOrg,
        membershipId,
      );
      expect(result.status).toBe('INACTIVE');
    });

    it('forbids ADMIN removing OWNER', async () => {
      await expect(
        service.removeMember(adminAuth, IDS.activeOrg, IDS.ownerMem),
      ).rejects.toThrow(ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE);
      await expect(
        service.removeMember(adminAuth, IDS.activeOrg, IDS.ownerMem),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('forbids self-removal', async () => {
      await expect(
        service.removeMember(ownerAuth, IDS.activeOrg, IDS.ownerMem),
      ).rejects.toThrow(ORGANIZATION_MEMBER_SELF_REMOVE_FORBIDDEN_MESSAGE);
      await expect(
        service.removeMember(adminAuth, IDS.activeOrg, IDS.adminMem),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('allows OWNER to remove another OWNER when one ACTIVE OWNER remains', async () => {
      const result = await service.removeMember(
        ownerAuth,
        IDS.dualOwnerOrg,
        IDS.dualOwner2Mem,
      );
      expect(result.status).toBe('INACTIVE');
      expect(await countActiveOwners(db, IDS.dualOwnerOrg)).toBe(1);
    });

    it('keeps one ACTIVE OWNER after another OWNER is removed', async () => {
      await service.removeMember(
        ownerAuth,
        IDS.dualOwnerOrg,
        IDS.dualOwner2Mem,
      );

      await expect(
        service.removeMember(owner2Auth, IDS.dualOwnerOrg, IDS.dualOwnerMem),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.leave(ownerAuth, IDS.dualOwnerOrg)).rejects.toThrow(
        ORGANIZATION_OWNER_LEAVE_CONFLICT_MESSAGE,
      );
      await expect(
        service.removeMember(adminAuth, IDS.activeOrg, IDS.ownerMem),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(await countActiveOwners(db, IDS.activeOrg)).toBe(1);
      expect(await countActiveOwners(db, IDS.dualOwnerOrg)).toBe(1);
    });

    it('returns 404 for inactive, missing, and cross-org targets', async () => {
      await expect(
        service.removeMember(ownerAuth, IDS.activeOrg, IDS.memberMemInactive),
      ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
      await expect(
        service.removeMember(
          ownerAuth,
          IDS.activeOrg,
          '0b333333-3333-4333-8333-333333333399',
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.removeMember(ownerAuth, IDS.activeOrg, IDS.otherOwnerMem),
      ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
    });

    it.each([
      [IDS.pendingOrg, IDS.pendingMemberMem],
      [IDS.suspendedOrg, IDS.suspendedMemberMem],
      [IDS.rejectedOrg, IDS.rejectedMemberMem],
    ] as const)(
      'blocks removal when organization is not ACTIVE (%s)',
      async (organizationId, membershipId) => {
        await expect(
          service.removeMember(ownerAuth, organizationId, membershipId),
        ).rejects.toBeInstanceOf(ConflictException);
      },
    );

    it('blocks removal on pending organization with 409 for OWNER', async () => {
      await expect(
        service.removeMember(ownerAuth, IDS.pendingOrg, IDS.pendingMemberMem),
      ).rejects.toThrow(ORGANIZATION_MEMBERS_STATUS_CONFLICT_MESSAGE);
    });

    it('serializes concurrent owner removals so one ACTIVE OWNER remains', async () => {
      const results = await Promise.allSettled([
        service.removeMember(ownerAuth, IDS.dualOwnerOrg, IDS.dualOwner2Mem),
        service.removeMember(owner2Auth, IDS.dualOwnerOrg, IDS.dualOwnerMem),
      ]);

      const fulfilled = results.filter(
        (result) => result.status === 'fulfilled',
      );
      expect(fulfilled).toHaveLength(1);
      expect(await countActiveOwners(db, IDS.dualOwnerOrg)).toBe(1);
    });

    it('records MEMBERSHIP_REMOVED without deleting the membership row', async () => {
      const countBefore = await countOrgMemberships(db, IDS.activeOrg);
      await service.removeMember(ownerAuth, IDS.activeOrg, IDS.memberMem);
      expect(await countOrgMemberships(db, IDS.activeOrg)).toBe(countBefore);

      const [audit] = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.action, 'MEMBERSHIP_REMOVED'),
            eq(auditLogs.resourceId, IDS.memberMem),
          ),
        );
      expect(audit?.actorUserId).toBe(IDS.owner);
      expect(audit?.resourceType).toBe('MEMBERSHIP');
      expect(audit?.metadata).toEqual({ organizationId: IDS.activeOrg });
      expect(audit?.beforeState).toEqual({ status: 'ACTIVE', role: 'MEMBER' });
      expect(audit?.afterState).toEqual({
        status: 'INACTIVE',
        role: 'MEMBER',
      });
    });

    it('rolls back removal when audit insertion fails', async () => {
      const failing = failingMembersService(db);
      await expect(
        failing.removeMember(ownerAuth, IDS.activeOrg, IDS.memberMem),
      ).rejects.toThrow('audit insert failed');

      const row = await loadMembership(db, IDS.memberMem);
      expect(row?.status).toBe('ACTIVE');
    });
  });

  describe('change role', () => {
    it.each(['ADMIN', 'MANAGER', 'OPERATOR', 'MEMBER'] as const)(
      'allows OWNER to assign %s',
      async (role) => {
        const result = await service.changeMemberRole(
          ownerAuth,
          IDS.activeOrg,
          IDS.memberMem,
          role,
        );
        expect(result.role).toBe(role);
        expect((await loadMembership(db, IDS.memberMem))?.role).toBe(role);
      },
    );

    it.each(['MANAGER', 'OPERATOR', 'MEMBER'] as const)(
      'allows ADMIN to assign %s',
      async (role) => {
        const result = await service.changeMemberRole(
          adminAuth,
          IDS.activeOrg,
          IDS.memberMem,
          role,
        );
        expect(result.role).toBe(role);
      },
    );

    it('forbids ADMIN changing an OWNER role', async () => {
      await expect(
        service.changeMemberRole(
          adminAuth,
          IDS.activeOrg,
          IDS.ownerMem,
          'ADMIN',
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect((await loadMembership(db, IDS.ownerMem))?.role).toBe('OWNER');
    });

    it('forbids self-role change', async () => {
      await expect(
        service.changeMemberRole(
          ownerAuth,
          IDS.activeOrg,
          IDS.ownerMem,
          'ADMIN',
        ),
      ).rejects.toThrow(ORGANIZATION_MEMBER_SELF_ROLE_FORBIDDEN_MESSAGE);
    });

    it('allows OWNER to change another OWNER role when one ACTIVE OWNER remains', async () => {
      const result = await service.changeMemberRole(
        ownerAuth,
        IDS.dualOwnerOrg,
        IDS.dualOwner2Mem,
        'ADMIN',
      );
      expect(result.role).toBe('ADMIN');
      expect(await countActiveOwners(db, IDS.dualOwnerOrg)).toBe(1);
    });

    it('keeps one ACTIVE OWNER after another OWNER is demoted', async () => {
      await service.changeMemberRole(
        ownerAuth,
        IDS.dualOwnerOrg,
        IDS.dualOwner2Mem,
        'ADMIN',
      );

      await expect(
        service.changeMemberRole(
          owner2Auth,
          IDS.dualOwnerOrg,
          IDS.dualOwnerMem,
          'ADMIN',
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.changeMemberRole(
          ownerAuth,
          IDS.activeOrg,
          IDS.ownerMem,
          'ADMIN',
        ),
      ).rejects.toThrow(ORGANIZATION_MEMBER_SELF_ROLE_FORBIDDEN_MESSAGE);

      expect(await countActiveOwners(db, IDS.activeOrg)).toBe(1);
      expect(await countActiveOwners(db, IDS.dualOwnerOrg)).toBe(1);
    });

    it('returns 404 for inactive, missing, and cross-org targets', async () => {
      await expect(
        service.changeMemberRole(
          ownerAuth,
          IDS.activeOrg,
          IDS.memberMemInactive,
          'MANAGER',
        ),
      ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
      await expect(
        service.changeMemberRole(
          ownerAuth,
          IDS.activeOrg,
          '0b333333-3333-4333-8333-333333333399',
          'MANAGER',
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.changeMemberRole(
          ownerAuth,
          IDS.activeOrg,
          IDS.otherOwnerMem,
          'ADMIN',
        ),
      ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
    });

    it('blocks role changes when organization is not ACTIVE', async () => {
      await expect(
        service.changeMemberRole(
          ownerAuth,
          IDS.pendingOrg,
          IDS.pendingMemberMem,
          'MANAGER',
        ),
      ).rejects.toThrow(ORGANIZATION_MEMBERS_STATUS_CONFLICT_MESSAGE);
    });

    it('serializes concurrent owner demotions so one ACTIVE OWNER remains', async () => {
      const results = await Promise.allSettled([
        service.changeMemberRole(
          ownerAuth,
          IDS.dualOwnerOrg,
          IDS.dualOwner2Mem,
          'ADMIN',
        ),
        service.changeMemberRole(
          owner2Auth,
          IDS.dualOwnerOrg,
          IDS.dualOwnerMem,
          'ADMIN',
        ),
      ]);

      const fulfilled = results.filter(
        (result) => result.status === 'fulfilled',
      );
      expect(fulfilled.length).toBeGreaterThanOrEqual(1);
      expect(
        await countActiveOwners(db, IDS.dualOwnerOrg),
      ).toBeGreaterThanOrEqual(1);
    });

    it('records MEMBERSHIP_ROLE_CHANGED with before/after roles', async () => {
      await service.changeMemberRole(
        ownerAuth,
        IDS.activeOrg,
        IDS.memberMem,
        'MANAGER',
      );

      const [audit] = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.action, 'MEMBERSHIP_ROLE_CHANGED'),
            eq(auditLogs.resourceId, IDS.memberMem),
          ),
        );
      expect(audit?.actorUserId).toBe(IDS.owner);
      expect(audit?.resourceType).toBe('MEMBERSHIP');
      expect(audit?.beforeState).toEqual({ role: 'MEMBER' });
      expect(audit?.afterState).toEqual({ role: 'MANAGER' });
      expect(audit?.metadata).toEqual({ organizationId: IDS.activeOrg });
    });

    it('rolls back role change when audit insertion fails', async () => {
      const failing = failingMembersService(db);
      await expect(
        failing.changeMemberRole(
          ownerAuth,
          IDS.activeOrg,
          IDS.memberMem,
          'MANAGER',
        ),
      ).rejects.toThrow('audit insert failed');

      expect((await loadMembership(db, IDS.memberMem))?.role).toBe('MEMBER');
    });
  });

  describe('authorization and history', () => {
    it('does not let Super Admin bypass membership permissions', async () => {
      await expect(
        service.leave(superAdminAuth, IDS.activeOrg),
      ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
      await expect(
        service.removeMember(superAdminAuth, IDS.activeOrg, IDS.memberMem),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.changeMemberRole(
          superAdminAuth,
          IDS.activeOrg,
          IDS.memberMem,
          'MANAGER',
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('does not let a Super Admin member manage beyond their membership role', async () => {
      await db
        .update(users)
        .set({ platformRole: 'USER' })
        .where(eq(users.id, IDS.member));
      await db.insert(memberships).values({
        id: '0b333333-3333-4333-8333-333333333340',
        userId: IDS.superAdminLike,
        organizationId: IDS.activeOrg,
        role: 'MEMBER',
        status: 'ACTIVE',
        startedAt: new Date('2026-12-17T12:00:00.000Z'),
        createdAt: new Date('2026-12-17T12:00:00.000Z'),
        updatedAt: new Date('2026-12-17T12:00:00.000Z'),
      });

      await expect(
        service.removeMember(superAdminAuth, IDS.activeOrg, IDS.managerMem),
      ).rejects.toThrow(ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE);
    });
  });
});

function authContext(
  userId: string,
  platformRole: 'USER' | 'SUPER_ADMIN' = 'USER',
): AuthenticatedSessionContext {
  return {
    userId,
    sessionId: `session-${userId}`,
    user: {
      id: userId,
      fullName: 'Test User',
      email: `${userId}@example.com`,
      phone: '+14155550000',
      platformRole,
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };
}

function failingMembersService(
  db: PostgresJsDatabase<typeof schema>,
): OrganizationMembersService {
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
  return new OrganizationMembersService(database, config, failingAuditLogs);
}

async function loadMembership(
  db: PostgresJsDatabase<typeof schema>,
  membershipId: string,
) {
  const [row] = await db
    .select()
    .from(memberships)
    .where(eq(memberships.id, membershipId))
    .limit(1);
  return row;
}

async function countOrgMemberships(
  db: PostgresJsDatabase<typeof schema>,
  organizationId: string,
): Promise<number> {
  const rows = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(eq(memberships.organizationId, organizationId));
  return rows.length;
}

async function countActiveOwners(
  db: PostgresJsDatabase<typeof schema>,
  organizationId: string,
): Promise<number> {
  const rows = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(
      and(
        eq(memberships.organizationId, organizationId),
        eq(memberships.role, 'OWNER'),
        eq(memberships.status, 'ACTIVE'),
      ),
    );
  return rows.length;
}

async function seedMutationIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  const now = new Date('2026-12-17T12:00:00.000Z');

  await db.insert(users).values(
    USER_IDS.map((id, index) => ({
      id,
      fullName: `Mutation User ${index + 1}`,
      email: `mutation.user.${index + 1}@resqgrid.test`,
      phone: `+14155554${String(index + 1).padStart(3, '0')}`,
      passwordHash: `hash-${index + 1}`,
      platformRole: 'USER' as const,
      status: 'ACTIVE' as const,
      otpVerifiedAt: now,
      createdAt: now,
      updatedAt: now,
    })),
  );

  await db
    .insert(organizations)
    .values([
      orgRow(IDS.activeOrg, 'Mutation Active Org', 'ACTIVE', now),
      orgRow(IDS.dualOwnerOrg, 'Mutation Dual Owner Org', 'ACTIVE', now),
      orgRow(
        IDS.pendingOrg,
        'Mutation Pending Org',
        'PENDING_VERIFICATION',
        now,
      ),
      orgRow(IDS.suspendedOrg, 'Mutation Suspended Org', 'SUSPENDED', now),
      orgRow(IDS.rejectedOrg, 'Mutation Rejected Org', 'REJECTED', now),
      orgRow(IDS.otherOrg, 'Mutation Other Org', 'ACTIVE', now),
    ]);

  await db.insert(memberships).values([
    membershipRow(
      IDS.ownerMem,
      IDS.owner,
      IDS.activeOrg,
      'OWNER',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.adminMem,
      IDS.admin,
      IDS.activeOrg,
      'ADMIN',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.managerMem,
      IDS.manager,
      IDS.activeOrg,
      'MANAGER',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.operatorMem,
      IDS.operator,
      IDS.activeOrg,
      'OPERATOR',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.memberMem,
      IDS.member,
      IDS.activeOrg,
      'MEMBER',
      'ACTIVE',
      now,
    ),
    {
      ...membershipRow(
        IDS.memberMemInactive,
        IDS.member,
        IDS.activeOrg,
        'OPERATOR',
        'INACTIVE',
        now,
      ),
      startedAt: new Date('2026-12-01T10:00:00.000Z'),
      endedAt: new Date('2026-12-10T10:00:00.000Z'),
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
    },
    membershipRow(
      IDS.dualOwnerMem,
      IDS.owner,
      IDS.dualOwnerOrg,
      'OWNER',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.dualOwner2Mem,
      IDS.owner2,
      IDS.dualOwnerOrg,
      'OWNER',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.pendingOwnerMem,
      IDS.owner,
      IDS.pendingOrg,
      'OWNER',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.pendingMemberMem,
      IDS.member,
      IDS.pendingOrg,
      'MEMBER',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.suspendedOwnerMem,
      IDS.owner,
      IDS.suspendedOrg,
      'OWNER',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.suspendedMemberMem,
      IDS.member,
      IDS.suspendedOrg,
      'MEMBER',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.rejectedOwnerMem,
      IDS.owner,
      IDS.rejectedOrg,
      'OWNER',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.rejectedMemberMem,
      IDS.member,
      IDS.rejectedOrg,
      'MEMBER',
      'ACTIVE',
      now,
    ),
    membershipRow(
      IDS.otherOwnerMem,
      IDS.owner,
      IDS.otherOrg,
      'OWNER',
      'ACTIVE',
      now,
    ),
  ]);
}

function orgRow(
  id: string,
  name: string,
  status: 'ACTIVE' | 'PENDING_VERIFICATION' | 'SUSPENDED' | 'REJECTED',
  now: Date,
) {
  return {
    id,
    name,
    type: 'NGO' as const,
    capability: 'RECEIVE' as const,
    status,
    createdByUserId: IDS.owner,
    approvedAt: status === 'ACTIVE' || status === 'SUSPENDED' ? now : undefined,
    approvedByUserId:
      status === 'ACTIVE' || status === 'SUSPENDED' ? IDS.owner : undefined,
    createdAt: now,
    updatedAt: now,
  };
}

function membershipRow(
  id: string,
  userId: string,
  organizationId: string,
  role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'OPERATOR' | 'MEMBER',
  status: 'ACTIVE' | 'INACTIVE',
  now: Date,
) {
  return {
    id,
    userId,
    organizationId,
    role,
    status,
    startedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

async function cleanupMutationIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db
    .delete(auditLogs)
    .where(inArray(auditLogs.actorUserId, [...USER_IDS]));
  await db
    .delete(memberships)
    .where(inArray(memberships.organizationId, [...ORG_IDS]));
  await db.delete(organizations).where(inArray(organizations.id, [...ORG_IDS]));
  await db.delete(users).where(inArray(users.id, [...USER_IDS]));
}
