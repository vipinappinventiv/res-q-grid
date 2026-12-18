import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import type { AppConfig } from '../../../config/env.validation';
import {
  ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE,
  ADMIN_USERS_CURSOR_INVALID_MESSAGE,
  USER_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import type { DatabaseService } from '../../../database/database.service';
import * as schema from '../../../database/schema';
import {
  auditLogs,
  memberships,
  organizations,
  sessions,
  users,
} from '../../../database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { encodeAdminUsersCursor } from './admin-users-cursor';
import { AdminUsersService } from './admin-users.service';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

/** Isolates this suite from other users already present in the shared database. */
const SEARCH_TOKEN = 'rqgadminlist';

const IDS = {
  activeAda: '0e111111-1111-4111-8111-111111111111',
  suspendedBob: '0e111111-1111-4111-8111-111111111112',
  unverifiedCara: '0e111111-1111-4111-8111-111111111113',
  phoneMatch: '0e111111-1111-4111-8111-111111111114',
  temporarySuperAdmin: '0e111111-1111-4111-8111-111111111115',
  restaurantOrg: '0e222222-2222-4222-8222-222222222221',
  ngoOrg: '0e222222-2222-4222-8222-222222222222',
  activeMembership: '0e333333-3333-4333-8333-333333333331',
  endedMembership: '0e333333-3333-4333-8333-333333333332',
  activeSession: '0e444444-4444-4444-8444-444444444441',
  secondActiveSession: '0e444444-4444-4444-8444-444444444442',
  alreadyRevokedSession: '0e444444-4444-4444-8444-444444444443',
  phoneMatchSession: '0e444444-4444-4444-8444-444444444444',
} as const;

const USER_IDS = [
  IDS.activeAda,
  IDS.suspendedBob,
  IDS.unverifiedCara,
  IDS.phoneMatch,
  IDS.temporarySuperAdmin,
] as const;

const ORGANIZATION_IDS = [IDS.restaurantOrg, IDS.ngoOrg] as const;

const MEMBERSHIP_IDS = [IDS.activeMembership, IDS.endedMembership] as const;

const SESSION_IDS = [
  IDS.activeSession,
  IDS.secondActiveSession,
  IDS.alreadyRevokedSession,
  IDS.phoneMatchSession,
] as const;

const PRIOR_REVOKED_AT = new Date('2026-12-16T10:00:00.000Z');

describe('AdminUsersService PostgreSQL integration', () => {
  let client: Sql;
  let db: PostgresJsDatabase<typeof schema>;
  let service: AdminUsersService;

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

    service = new AdminUsersService(database, config, new AuditLogsService());

    await cleanupAdminUsersIntegrationData(db);
    await seedAdminUsersIntegrationData(db);
  }, 60_000);

  afterAll(async () => {
    if (db) {
      await cleanupAdminUsersIntegrationData(db);
    }
    if (client) {
      await client.end({ timeout: 5 });
    }
  }, 60_000);

  it('searches by name, email, and phone', async () => {
    const byName = await service.listUsers({ q: `${SEARCH_TOKEN} Ada` });
    expect(byName.items.map((item) => item.id)).toEqual([IDS.activeAda]);

    const byEmail = await service.listUsers({
      q: `${SEARCH_TOKEN}.bob.suspended@`,
    });
    expect(byEmail.items.map((item) => item.id)).toEqual([IDS.suspendedBob]);

    const byPhone = await service.listUsers({ q: '9995552999' });
    expect(byPhone.items.map((item) => item.id)).toEqual([IDS.phoneMatch]);
  });

  it('filters ACTIVE and SUSPENDED users', async () => {
    const active = await service.listUsers({
      q: SEARCH_TOKEN,
      status: 'ACTIVE',
    });
    expect(active.items.every((item) => item.status === 'ACTIVE')).toBe(true);
    expect(active.items.map((item) => item.id).sort()).toEqual(
      [IDS.activeAda, IDS.unverifiedCara, IDS.phoneMatch].sort(),
    );

    const suspended = await service.listUsers({
      q: SEARCH_TOKEN,
      status: 'SUSPENDED',
    });
    expect(suspended.items.map((item) => item.id)).toEqual([IDS.suspendedBob]);
  });

  it('includes unverified and SUPER_ADMIN users', async () => {
    const result = await service.listUsers({
      q: `${SEARCH_TOKEN}.cara.unverified`,
    });
    expect(result.items).toEqual([
      expect.objectContaining({
        id: IDS.unverifiedCara,
        otpVerifiedAt: null,
        platformRole: 'USER',
      }),
    ]);

    const [existingSuperAdmin] = await db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.platformRole, 'SUPER_ADMIN'))
      .limit(1);

    if (existingSuperAdmin !== undefined) {
      const admins = await service.listUsers({ q: existingSuperAdmin.email });
      expect(admins.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: existingSuperAdmin.id,
            platformRole: 'SUPER_ADMIN',
          }),
        ]),
      );
      return;
    }

    await db.insert(users).values({
      id: IDS.temporarySuperAdmin,
      fullName: `${SEARCH_TOKEN} Temporary Super Admin`,
      email: `${SEARCH_TOKEN}.temp.super@example.com`,
      phone: '+14155552005',
      passwordHash: 'hash-temp-super',
      platformRole: 'SUPER_ADMIN',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-12-17T12:00:00.000Z'),
      createdAt: new Date('2026-12-17T07:00:00.000Z'),
      updatedAt: new Date('2026-12-17T12:00:00.000Z'),
    });

    try {
      const admins = await service.listUsers({
        q: `${SEARCH_TOKEN}.temp.super@`,
      });
      expect(admins.items).toEqual([
        expect.objectContaining({
          id: IDS.temporarySuperAdmin,
          platformRole: 'SUPER_ADMIN',
        }),
      ]);
    } finally {
      await db.delete(users).where(eq(users.id, IDS.temporarySuperAdmin));
    }
  });

  it('paginates with cursors and rejects invalid or mismatched cursors', async () => {
    const firstPage = await service.listUsers({ q: SEARCH_TOKEN, limit: 2 });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.pagination.hasMore).toBe(true);
    expect(firstPage.pagination.nextCursor).toEqual(expect.any(String));

    const nextCursor = firstPage.pagination.nextCursor;
    expect(nextCursor).not.toBeNull();

    const secondPage = await service.listUsers({
      q: SEARCH_TOKEN,
      limit: 2,
      cursor: nextCursor ?? undefined,
    });
    expect(secondPage.items).toHaveLength(2);
    const firstIds = new Set(firstPage.items.map((item) => item.id));
    expect(secondPage.items.every((item) => !firstIds.has(item.id))).toBe(true);

    await expect(
      service.listUsers({ q: SEARCH_TOKEN, cursor: 'broken.cursor' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const anchor = firstPage.items[0];
    expect(anchor).toBeDefined();
    const mismatched = encodeAdminUsersCursor({
      scope: { q: SEARCH_TOKEN, status: 'ACTIVE' },
      createdAt: anchor.createdAt,
      id: anchor.id,
      hmacSecret: CURSOR_SECRET,
    });
    await expect(
      service.listUsers({
        q: SEARCH_TOKEN,
        status: 'SUSPENDED',
        cursor: mismatched,
      }),
    ).rejects.toThrow(ADMIN_USERS_CURSOR_INVALID_MESSAGE);
  });

  it('never returns passwordHash and supports empty results', async () => {
    const result = await service.listUsers({ q: SEARCH_TOKEN });
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('hash-');

    const empty = await service.listUsers({
      q: `${SEARCH_TOKEN}-missing-zzzz`,
    });
    expect(empty).toEqual({
      items: [],
      pagination: { limit: 20, hasMore: false, nextCursor: null },
    });
  });

  it('returns a single user by id without sensitive fields', async () => {
    const user = await service.getUserById(IDS.activeAda);
    expect(user).toEqual(
      expect.objectContaining({
        id: IDS.activeAda,
        fullName: `${SEARCH_TOKEN} Ada Lovelace`,
        email: `${SEARCH_TOKEN}.ada@example.com`,
        phone: '+14155552001',
        platformRole: 'USER',
        status: 'ACTIVE',
        profilePicUrl: null,
      }),
    );
    expect(JSON.stringify(user)).not.toContain('passwordHash');
    expect(JSON.stringify(user)).not.toContain('hash-');
  });

  it('rejects a missing user id with HTTP 404', async () => {
    await expect(
      service.getUserById('0e111111-1111-4111-8111-111111111199'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.getUserById('0e111111-1111-4111-8111-111111111199'),
    ).rejects.toThrow(USER_NOT_FOUND_MESSAGE);
  });

  it('lists active and historical memberships for a user', async () => {
    const result = await service.getUserOrganizations(IDS.activeAda, {});

    expect(result.items).toHaveLength(2);
    expect(result.items.map((item) => item.membershipId)).toEqual([
      IDS.activeMembership,
      IDS.endedMembership,
    ]);
    expect(result.items[0]).toEqual(
      expect.objectContaining({
        organizationId: IDS.restaurantOrg,
        organizationName: `${SEARCH_TOKEN} Restaurant`,
        organizationType: 'RESTAURANT',
        capability: 'DONATE',
        organizationStatus: 'ACTIVE',
        membershipId: IDS.activeMembership,
        role: 'OWNER',
        membershipStatus: 'ACTIVE',
        endedAt: null,
      }),
    );
    expect(result.items[1]).toEqual(
      expect.objectContaining({
        organizationId: IDS.ngoOrg,
        organizationName: `${SEARCH_TOKEN} NGO`,
        organizationType: 'NGO',
        capability: 'RECEIVE',
        organizationStatus: 'ACTIVE',
        membershipId: IDS.endedMembership,
        role: 'MEMBER',
        membershipStatus: 'INACTIVE',
        endedAt: new Date('2026-12-10T10:00:00.000Z'),
      }),
    );
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('registrationNumber');
    expect(JSON.stringify(result)).not.toContain('hash-');
  });

  it('returns an empty organizations list when the user has no memberships', async () => {
    await expect(
      service.getUserOrganizations(IDS.unverifiedCara, {}),
    ).resolves.toEqual({
      items: [],
      pagination: { limit: 20, hasMore: false, nextCursor: null },
    });
  });

  it('rejects organizations for a missing user with HTTP 404', async () => {
    await expect(
      service.getUserOrganizations('0e111111-1111-4111-8111-111111111199', {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.getUserOrganizations('0e111111-1111-4111-8111-111111111199', {}),
    ).rejects.toThrow(USER_NOT_FOUND_MESSAGE);
  });

  it('suspends a user, revokes active sessions, and preserves memberships', async () => {
    const actorId = await resolveSuspendActorId(db);

    const membershipsBefore = await db
      .select({
        id: memberships.id,
        status: memberships.status,
        endedAt: memberships.endedAt,
      })
      .from(memberships)
      .where(eq(memberships.userId, IDS.activeAda));

    const result = await service.suspendUser(actorId, IDS.activeAda);
    expect(result).toEqual(
      expect.objectContaining({
        id: IDS.activeAda,
        status: 'SUSPENDED',
        platformRole: 'USER',
      }),
    );
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('hash-');

    const activeSessions = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(eq(sessions.userId, IDS.activeAda), isNull(sessions.revokedAt)),
      );
    expect(activeSessions).toEqual([]);

    const revokedSessions = await db
      .select({
        id: sessions.id,
        revokedAt: sessions.revokedAt,
      })
      .from(sessions)
      .where(inArray(sessions.id, [...SESSION_IDS]));

    const byId = new Map(revokedSessions.map((row) => [row.id, row]));
    expect(byId.get(IDS.activeSession)?.revokedAt).toBeInstanceOf(Date);
    expect(byId.get(IDS.secondActiveSession)?.revokedAt).toBeInstanceOf(Date);
    expect(byId.get(IDS.alreadyRevokedSession)?.revokedAt).toEqual(
      PRIOR_REVOKED_AT,
    );
    expect(byId.get(IDS.phoneMatchSession)?.revokedAt).toBeNull();

    const membershipsAfter = await db
      .select({
        id: memberships.id,
        status: memberships.status,
        endedAt: memberships.endedAt,
      })
      .from(memberships)
      .where(eq(memberships.userId, IDS.activeAda));
    expect(membershipsAfter).toEqual(membershipsBefore);

    const auditRows = await db
      .select({
        action: auditLogs.action,
        resourceType: auditLogs.resourceType,
        resourceId: auditLogs.resourceId,
        beforeState: auditLogs.beforeState,
        afterState: auditLogs.afterState,
        actorUserId: auditLogs.actorUserId,
      })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, IDS.activeAda),
          eq(auditLogs.action, 'USER_SUSPENDED'),
        ),
      );
    expect(auditRows).toEqual([
      expect.objectContaining({
        action: 'USER_SUSPENDED',
        resourceType: 'USER',
        resourceId: IDS.activeAda,
        actorUserId: actorId,
        beforeState: { status: 'ACTIVE' },
        afterState: { status: 'SUSPENDED' },
      }),
    ]);

    const again = await service.suspendUser(actorId, IDS.activeAda);
    expect(again.status).toBe('SUSPENDED');
    const auditAfterIdempotent = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, IDS.activeAda),
          eq(auditLogs.action, 'USER_SUSPENDED'),
        ),
      );
    expect(auditAfterIdempotent).toHaveLength(1);

    await expect(service.suspendUser(actorId, actorId)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.suspendUser(actorId, actorId)).rejects.toThrow(
      ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE,
    );

    await expect(
      service.suspendUser(actorId, '0e111111-1111-4111-8111-111111111199'),
    ).rejects.toThrow(USER_NOT_FOUND_MESSAGE);

    const alreadySuspended = await service.suspendUser(
      actorId,
      IDS.suspendedBob,
    );
    expect(alreadySuspended.status).toBe('SUSPENDED');

    await Promise.all([
      service.suspendUser(actorId, IDS.phoneMatch),
      service.suspendUser(actorId, IDS.phoneMatch),
    ]);
    const phoneMatch = await service.getUserById(IDS.phoneMatch);
    expect(phoneMatch.status).toBe('SUSPENDED');
    const leftoverPhoneSessions = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(eq(sessions.userId, IDS.phoneMatch), isNull(sessions.revokedAt)),
      );
    expect(leftoverPhoneSessions).toEqual([]);
  });

  it('reactivates a suspended user without restoring sessions or memberships', async () => {
    const actorId = await resolveSuspendActorId(db);

    const membershipsBefore = await db
      .select({
        id: memberships.id,
        status: memberships.status,
        endedAt: memberships.endedAt,
      })
      .from(memberships)
      .where(eq(memberships.userId, IDS.activeAda));

    const sessionsBefore = await db
      .select({
        id: sessions.id,
        revokedAt: sessions.revokedAt,
      })
      .from(sessions)
      .where(eq(sessions.userId, IDS.activeAda));

    const result = await service.reactivateUser(actorId, IDS.activeAda);
    expect(result).toEqual(
      expect.objectContaining({
        id: IDS.activeAda,
        status: 'ACTIVE',
        platformRole: 'USER',
      }),
    );
    expect(JSON.stringify(result)).not.toContain('passwordHash');

    const sessionsAfter = await db
      .select({
        id: sessions.id,
        revokedAt: sessions.revokedAt,
      })
      .from(sessions)
      .where(eq(sessions.userId, IDS.activeAda));
    expect(sessionsAfter).toEqual(sessionsBefore);
    expect(sessionsAfter.every((session) => session.revokedAt !== null)).toBe(
      true,
    );

    const membershipsAfter = await db
      .select({
        id: memberships.id,
        status: memberships.status,
        endedAt: memberships.endedAt,
      })
      .from(memberships)
      .where(eq(memberships.userId, IDS.activeAda));
    expect(membershipsAfter).toEqual(membershipsBefore);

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
          eq(auditLogs.resourceId, IDS.activeAda),
          eq(auditLogs.action, 'USER_REACTIVATED'),
        ),
      );
    expect(auditRows).toEqual([
      expect.objectContaining({
        action: 'USER_REACTIVATED',
        resourceId: IDS.activeAda,
        actorUserId: actorId,
        beforeState: { status: 'SUSPENDED' },
        afterState: { status: 'ACTIVE' },
      }),
    ]);

    const again = await service.reactivateUser(actorId, IDS.activeAda);
    expect(again.status).toBe('ACTIVE');
    expect(again.updatedAt).toEqual(result.updatedAt);

    const auditAfterIdempotent = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, IDS.activeAda),
          eq(auditLogs.action, 'USER_REACTIVATED'),
        ),
      );
    expect(auditAfterIdempotent).toHaveLength(1);

    await Promise.all([
      service.reactivateUser(actorId, IDS.phoneMatch),
      service.reactivateUser(actorId, IDS.phoneMatch),
    ]);
    expect((await service.getUserById(IDS.phoneMatch)).status).toBe('ACTIVE');

    await expect(
      service.reactivateUser(actorId, '0e111111-1111-4111-8111-111111111199'),
    ).rejects.toThrow(USER_NOT_FOUND_MESSAGE);
  });

  it('rolls back user suspend when audit insertion fails (real PostgreSQL)', async () => {
    const actorId = await resolveSuspendActorId(db);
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
    const failingService = new AdminUsersService(
      database,
      config,
      failingAuditLogs,
    );

    await db
      .update(users)
      .set({ status: 'ACTIVE', updatedAt: new Date() })
      .where(eq(users.id, IDS.unverifiedCara));
    await db.insert(sessions).values({
      id: '0e444444-4444-4444-8444-444444444449',
      userId: IDS.unverifiedCara,
      tokenHash: 'hash-rollback-session-cara',
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
      revokedAt: null,
    });

    await expect(
      failingService.suspendUser(actorId, IDS.unverifiedCara),
    ).rejects.toThrow('audit insert failed');

    const [userRow] = await db
      .select({ status: users.status })
      .from(users)
      .where(eq(users.id, IDS.unverifiedCara))
      .limit(1);
    expect(userRow?.status).toBe('ACTIVE');

    const [sessionRow] = await db
      .select({ revokedAt: sessions.revokedAt })
      .from(sessions)
      .where(eq(sessions.id, '0e444444-4444-4444-8444-444444444449'))
      .limit(1);
    expect(sessionRow?.revokedAt).toBeNull();

    const auditRows = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, IDS.unverifiedCara),
          eq(auditLogs.action, 'USER_SUSPENDED'),
        ),
      );
    expect(auditRows).toEqual([]);

    await db
      .delete(sessions)
      .where(eq(sessions.id, '0e444444-4444-4444-8444-444444444449'));
  });
});

async function resolveSuspendActorId(
  db: PostgresJsDatabase<typeof schema>,
): Promise<string> {
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.platformRole, 'SUPER_ADMIN'))
    .limit(1);

  if (existing !== undefined) {
    return existing.id;
  }

  await db.insert(users).values({
    id: IDS.temporarySuperAdmin,
    fullName: `${SEARCH_TOKEN} Temporary Super Admin`,
    email: `${SEARCH_TOKEN}.temp.super@example.com`,
    phone: '+14155552005',
    passwordHash: 'hash-temp-super',
    platformRole: 'SUPER_ADMIN',
    status: 'ACTIVE',
    otpVerifiedAt: new Date('2026-12-17T12:00:00.000Z'),
    createdAt: new Date('2026-12-17T07:00:00.000Z'),
    updatedAt: new Date('2026-12-17T12:00:00.000Z'),
  });

  return IDS.temporarySuperAdmin;
}

async function seedAdminUsersIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  const now = new Date('2026-12-17T12:00:00.000Z');
  await db.insert(users).values([
    {
      id: IDS.activeAda,
      fullName: `${SEARCH_TOKEN} Ada Lovelace`,
      email: `${SEARCH_TOKEN}.ada@example.com`,
      phone: '+14155552001',
      passwordHash: 'hash-ada',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: now,
      createdAt: new Date('2026-12-17T12:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.suspendedBob,
      fullName: `${SEARCH_TOKEN} Bob Suspended`,
      email: `${SEARCH_TOKEN}.bob.suspended@example.com`,
      phone: '+14155552002',
      passwordHash: 'hash-bob',
      platformRole: 'USER',
      status: 'SUSPENDED',
      otpVerifiedAt: now,
      createdAt: new Date('2026-12-17T11:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.unverifiedCara,
      fullName: `${SEARCH_TOKEN} Cara Unverified`,
      email: `${SEARCH_TOKEN}.cara.unverified@example.com`,
      phone: '+14155552003',
      passwordHash: 'hash-cara',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: null,
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.phoneMatch,
      fullName: `${SEARCH_TOKEN} Phone Match`,
      email: `${SEARCH_TOKEN}.phone.match@example.com`,
      phone: '+19995552999',
      passwordHash: 'hash-phone',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: now,
      createdAt: new Date('2026-12-17T08:00:00.000Z'),
      updatedAt: now,
    },
  ]);

  await db.insert(organizations).values([
    {
      id: IDS.restaurantOrg,
      name: `${SEARCH_TOKEN} Restaurant`,
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'ACTIVE',
      registrationNumber: 'REG-SECRET-1',
      createdByUserId: IDS.activeAda,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: IDS.ngoOrg,
      name: `${SEARCH_TOKEN} NGO`,
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      registrationNumber: 'REG-SECRET-2',
      createdByUserId: IDS.activeAda,
      createdAt: now,
      updatedAt: now,
    },
  ]);

  await db.insert(memberships).values([
    {
      id: IDS.activeMembership,
      userId: IDS.activeAda,
      organizationId: IDS.restaurantOrg,
      role: 'OWNER',
      status: 'ACTIVE',
      startedAt: new Date('2026-12-15T10:00:00.000Z'),
      endedAt: null,
      createdAt: new Date('2026-12-15T10:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.endedMembership,
      userId: IDS.activeAda,
      organizationId: IDS.ngoOrg,
      role: 'MEMBER',
      status: 'INACTIVE',
      startedAt: new Date('2026-12-01T10:00:00.000Z'),
      endedAt: new Date('2026-12-10T10:00:00.000Z'),
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
      updatedAt: now,
    },
  ]);

  const sessionExpiresAt = new Date('2027-01-01T00:00:00.000Z');
  await db.insert(sessions).values([
    {
      id: IDS.activeSession,
      userId: IDS.activeAda,
      tokenHash: 'hash-active-session-ada-1',
      expiresAt: sessionExpiresAt,
      revokedAt: null,
    },
    {
      id: IDS.secondActiveSession,
      userId: IDS.activeAda,
      tokenHash: 'hash-active-session-ada-2',
      expiresAt: sessionExpiresAt,
      revokedAt: null,
    },
    {
      id: IDS.alreadyRevokedSession,
      userId: IDS.activeAda,
      tokenHash: 'hash-revoked-session-ada',
      expiresAt: sessionExpiresAt,
      revokedAt: PRIOR_REVOKED_AT,
    },
    {
      id: IDS.phoneMatchSession,
      userId: IDS.phoneMatch,
      tokenHash: 'hash-active-session-phone',
      expiresAt: sessionExpiresAt,
      revokedAt: null,
    },
  ]);
}

async function cleanupAdminUsersIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db
    .delete(auditLogs)
    .where(inArray(auditLogs.resourceId, [...USER_IDS]));
  await db
    .delete(sessions)
    .where(
      inArray(sessions.tokenHash, [
        'hash-active-session-ada-1',
        'hash-active-session-ada-2',
        'hash-revoked-session-ada',
        'hash-active-session-phone',
        'hash-rollback-session-cara',
      ]),
    );
  await db
    .delete(sessions)
    .where(
      inArray(sessions.id, [
        ...SESSION_IDS,
        '0e444444-4444-4444-8444-444444444449',
      ]),
    );
  await db
    .delete(memberships)
    .where(inArray(memberships.id, [...MEMBERSHIP_IDS]));
  await db
    .delete(organizations)
    .where(inArray(organizations.id, [...ORGANIZATION_IDS]));
  await db.delete(users).where(inArray(users.id, [...USER_IDS]));
}
