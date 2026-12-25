import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { inArray } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import type { AppConfig } from '../../../config/env.validation';
import { ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';
import type { DatabaseService } from '../../../database/database.service';
import * as schema from '../../../database/schema';
import { auditLogs, users } from '../../../database/schema';
import { ADMIN_AUDIT_LOG_ACTIONS } from '../dto/list-admin-audit-logs-query.dto';
import { AdminAuditLogsService } from './admin-audit-logs.service';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

const IDS = {
  actor: '1a111111-1111-4111-8111-111111111111',
  otherActor: '1a111111-1111-4111-8111-111111111112',
  emptyActor: '1a111111-1111-4111-8111-111111111113',
  targetUser: '1a111111-1111-4111-8111-111111111114',
  organization: '1a222222-2222-4222-8222-222222222221',
  otherOrganization: '1a222222-2222-4222-8222-222222222222',
  joinRequest: '1a555555-5555-4555-8555-555555555551',
  otherJoinRequest: '1a555555-5555-4555-8555-555555555552',
  newest: '1a444444-4444-4444-8444-444444444441',
  middleHighId: '1a444444-4444-4444-8444-444444444443',
  middleLowId: '1a444444-4444-4444-8444-444444444442',
  oldest: '1a444444-4444-4444-8444-444444444440',
  otherActorLog: '1a444444-4444-4444-8444-444444444444',
  sanitized: '1a444444-4444-4444-8444-444444444445',
  nullSnapshot: '1a444444-4444-4444-8444-444444444446',
  boundaryFrom: '1a444444-4444-4444-8444-444444444447',
  boundaryTo: '1a444444-4444-4444-8444-444444444448',
} as const;

const USER_IDS = [
  IDS.actor,
  IDS.otherActor,
  IDS.emptyActor,
  IDS.targetUser,
] as const;

const ACTION_LOG_IDS = [
  '1a444444-4444-4444-8444-444444444450',
  '1a444444-4444-4444-8444-444444444451',
  '1a444444-4444-4444-8444-444444444452',
  '1a444444-4444-4444-8444-444444444453',
  '1a444444-4444-4444-8444-444444444454',
  '1a444444-4444-4444-8444-444444444455',
  '1a444444-4444-4444-8444-444444444456',
  '1a444444-4444-4444-8444-444444444457',
  '1a444444-4444-4444-8444-444444444458',
  '1a444444-4444-4444-8444-444444444459',
  '1a444444-4444-4444-8444-44444444445a',
  '1a444444-4444-4444-8444-44444444445b',
  '1a444444-4444-4444-8444-44444444445c',
  '1a444444-4444-4444-8444-44444444445d',
  '1a444444-4444-4444-8444-44444444445e',
  '1a444444-4444-4444-8444-44444444445f',
  '1a444444-4444-4444-8444-444444444460',
  '1a444444-4444-4444-8444-444444444461',
] as const;

describe('AdminAuditLogsService PostgreSQL integration', () => {
  let client: Sql;
  let db: PostgresJsDatabase<typeof schema>;
  let service: AdminAuditLogsService;
  const capturedQueries: { sql: string; params: unknown[] }[] = [];

  beforeAll(async () => {
    client = postgres(DATABASE_URL, { max: 10 });
    db = drizzle(client, {
      schema,
      logger: {
        logQuery(query, params) {
          capturedQueries.push({ sql: query, params });
        },
      },
    });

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

    service = new AdminAuditLogsService(database, config);

    await cleanupAuditLogIntegrationData(db);
    await seedAuditLogIntegrationData(db);
  }, 60_000);

  afterAll(async () => {
    if (db) {
      await cleanupAuditLogIntegrationData(db);
    }
    if (client) {
      await client.end({ timeout: 5 });
    }
  }, 60_000);

  it('returns an empty result for an actor with no audit logs', async () => {
    const result = await service.listAuditLogs({ actorUserId: IDS.emptyActor });
    expect(result).toEqual({
      items: [],
      pagination: { limit: 20, hasMore: false, nextCursor: null },
    });
  });

  it('returns multiple events newest first', async () => {
    const result = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-18T10:00:00.000Z',
      createdTo: '2026-12-18T12:00:00.000Z',
      limit: 50,
    });

    expect(result.items.map((item) => item.id)).toEqual([
      IDS.newest,
      IDS.middleHighId,
      IDS.middleLowId,
      IDS.oldest,
    ]);
  });

  it('breaks createdAt ties with id DESC', async () => {
    const result = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-18T11:00:00.000Z',
      createdTo: '2026-12-18T11:00:00.000Z',
    });

    expect(result.items.map((item) => item.id)).toEqual([
      IDS.middleHighId,
      IDS.middleLowId,
    ]);
  });

  it('paginates without duplicates or missing rows', async () => {
    const first = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-18T10:00:00.000Z',
      createdTo: '2026-12-18T12:00:00.000Z',
      limit: 2,
    });
    expect(first.items).toHaveLength(2);
    expect(first.pagination.limit).toBe(2);
    expect(first.pagination.hasMore).toBe(true);
    expect(first.pagination.nextCursor).toEqual(expect.any(String));
    expect(first.items.map((item) => item.id)).toEqual([
      IDS.newest,
      IDS.middleHighId,
    ]);

    const second = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-18T10:00:00.000Z',
      createdTo: '2026-12-18T12:00:00.000Z',
      limit: 2,
      cursor: first.pagination.nextCursor ?? undefined,
    });
    expect(second.items.map((item) => item.id)).toEqual([
      IDS.middleLowId,
      IDS.oldest,
    ]);
    expect(second.pagination.hasMore).toBe(false);
    expect(second.pagination.nextCursor).toBeNull();

    const combined = [...first.items, ...second.items].map((item) => item.id);
    expect(new Set(combined).size).toBe(combined.length);
    expect(combined).toEqual([
      IDS.newest,
      IDS.middleHighId,
      IDS.middleLowId,
      IDS.oldest,
    ]);
  });

  it('honors an exact limit when more rows exist', async () => {
    const result = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-18T10:00:00.000Z',
      createdTo: '2026-12-18T12:00:00.000Z',
      limit: 3,
    });
    expect(result.items).toHaveLength(3);
    expect(result.pagination.limit).toBe(3);
    expect(result.pagination.hasMore).toBe(true);
    expect(result.items.map((item) => item.id)).toEqual([
      IDS.newest,
      IDS.middleHighId,
      IDS.middleLowId,
    ]);
  });

  it('filters by action, resource type, resource id, and actor', async () => {
    const byAction = await service.listAuditLogs({
      actorUserId: IDS.actor,
      action: 'USER_SUSPENDED',
      createdFrom: '2026-12-18T10:00:00.000Z',
      createdTo: '2026-12-18T12:00:00.000Z',
    });
    expect(byAction.items.map((item) => item.id)).toEqual([IDS.newest]);

    const byType = await service.listAuditLogs({
      actorUserId: IDS.actor,
      resourceType: 'ORGANIZATION',
      createdFrom: '2026-12-18T10:00:00.000Z',
      createdTo: '2026-12-18T12:00:00.000Z',
    });
    expect(
      byType.items.every((item) => item.resourceType === 'ORGANIZATION'),
    ).toBe(true);
    expect(byType.items.map((item) => item.id)).toEqual([
      IDS.middleLowId,
      IDS.oldest,
    ]);

    const byResource = await service.listAuditLogs({
      actorUserId: IDS.actor,
      resourceId: IDS.targetUser,
      createdFrom: '2026-12-18T10:00:00.000Z',
      createdTo: '2026-12-18T12:00:00.000Z',
    });
    expect(
      byResource.items.every((item) => item.resourceId === IDS.targetUser),
    ).toBe(true);
    expect(byResource.items.map((item) => item.id)).toEqual([
      IDS.newest,
      IDS.middleHighId,
    ]);

    const byOtherActor = await service.listAuditLogs({
      actorUserId: IDS.otherActor,
    });
    expect(byOtherActor.items.map((item) => item.id)).toEqual([
      IDS.otherActorLog,
    ]);
  });

  it('applies inclusive createdFrom and createdTo boundaries', async () => {
    const fromBoundary = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-17T08:00:00.000Z',
      createdTo: '2026-12-17T08:00:00.000Z',
    });
    expect(fromBoundary.items.map((item) => item.id)).toEqual([
      IDS.boundaryFrom,
    ]);

    const toBoundary = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-17T09:00:00.000Z',
      createdTo: '2026-12-17T09:00:00.000Z',
    });
    expect(toBoundary.items.map((item) => item.id)).toEqual([IDS.boundaryTo]);

    const afterFrom = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-17T08:00:00.001Z',
      createdTo: '2026-12-17T09:00:00.000Z',
    });
    expect(afterFrom.items.map((item) => item.id)).toEqual([IDS.boundaryTo]);

    const beforeTo = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-17T08:00:00.000Z',
      createdTo: '2026-12-17T08:59:59.999Z',
    });
    expect(beforeTo.items.map((item) => item.id)).toEqual([IDS.boundaryFrom]);
  });

  it('applies combined filters', async () => {
    const result = await service.listAuditLogs({
      actorUserId: IDS.actor,
      action: 'USER_REACTIVATED',
      resourceType: 'USER',
      resourceId: IDS.targetUser,
      createdFrom: '2026-12-18T11:00:00.000Z',
      createdTo: '2026-12-18T11:00:00.000Z',
    });
    expect(result.items.map((item) => item.id)).toEqual([IDS.middleHighId]);
  });

  it('rejects a cursor when filters change', async () => {
    const first = await service.listAuditLogs({
      actorUserId: IDS.actor,
      action: 'USER_SUSPENDED',
      limit: 1,
    });
    expect(first.pagination.nextCursor).toEqual(expect.any(String));

    await expect(
      service.listAuditLogs({
        actorUserId: IDS.actor,
        action: 'USER_REACTIVATED',
        cursor: first.pagination.nextCursor ?? undefined,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.listAuditLogs({
        actorUserId: IDS.actor,
        action: 'USER_REACTIVATED',
        cursor: first.pagination.nextCursor ?? undefined,
      }),
    ).rejects.toThrow(ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE);
  });

  it('joins safe actor details and never returns passwordHash', async () => {
    const result = await service.listAuditLogs({
      actorUserId: IDS.actor,
      action: 'USER_SUSPENDED',
      createdFrom: '2026-12-18T12:00:00.000Z',
      createdTo: '2026-12-18T12:00:00.000Z',
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.actor).toEqual({
      id: IDS.actor,
      fullName: 'Audit Actor',
      email: 'audit.actor@resqgrid.test',
      platformRole: 'USER',
      status: 'ACTIVE',
    });
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('hash-audit-actor');
  });

  it('lists every existing audit action including membership actions', async () => {
    const result = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-16T00:00:00.000Z',
      createdTo: '2026-12-16T23:59:59.999Z',
      limit: 50,
    });

    expect(result.items.map((item) => item.action).sort()).toEqual(
      [...ADMIN_AUDIT_LOG_ACTIONS].sort(),
    );
    expect(result.items).toHaveLength(ADMIN_AUDIT_LOG_ACTIONS.length);
    expect(result.items.map((item) => item.action)).toEqual(
      expect.arrayContaining([
        'MEMBERSHIP_ROLE_CHANGED',
        'MEMBERSHIP_REMOVED',
        'MEMBERSHIP_LEFT',
      ]),
    );
  });

  it.each([
    [
      'DONATION',
      [
        'DONATION_CANCELLED',
        'DONATION_PUBLISHED',
        'DONATION_REPUBLISHED',
        'DONATION_UPDATED',
        'DONATION_VERIFIED',
      ],
    ],
    [
      'DONATION_REQUEST',
      ['DONATION_REQUEST_ACCEPTED', 'DONATION_REQUEST_REJECTED'],
    ],
  ] as const)(
    'filters by resource type %s and returns its donation actions',
    async (resourceType, actions) => {
      const result = await service.listAuditLogs({
        actorUserId: IDS.actor,
        resourceType,
        limit: 50,
      });

      expect(result.items.map((item) => item.action).sort()).toEqual(actions);
      expect(result.items.map((item) => item.resourceType)).toEqual(
        actions.map(() => resourceType),
      );
    },
  );

  it('sanitizes stored JSONB snapshots and metadata', async () => {
    const allowed = await service.listAuditLogs({
      actorUserId: IDS.actor,
      resourceId: IDS.sanitized,
    });
    expect(allowed.items).toHaveLength(1);
    expect(allowed.items[0]?.beforeState).toEqual({
      status: 'ACTIVE',
      role: 'MEMBER',
    });
    expect(allowed.items[0]?.afterState).toEqual({
      status: 'INACTIVE',
      role: 'MEMBER',
    });
    expect(allowed.items[0]?.metadata).toEqual({
      organizationId: IDS.organization,
    });

    const serialized = JSON.stringify(allowed);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('otp');
    expect(serialized).not.toContain('sessionToken');
    expect(serialized).not.toContain('"token"');
    expect(serialized).not.toContain('nested');

    const emptySnapshots = await service.listAuditLogs({
      actorUserId: IDS.actor,
      resourceId: IDS.nullSnapshot,
    });
    expect(emptySnapshots.items[0]?.beforeState).toBeNull();
    expect(emptySnapshots.items[0]?.afterState).toBeNull();
    expect(emptySnapshots.items[0]?.metadata).toBeNull();
  });

  it('does not duplicate audit rows through the actor join', async () => {
    const result = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-18T10:00:00.000Z',
      createdTo: '2026-12-18T12:00:00.000Z',
      limit: 50,
    });
    const ids = result.items.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(4);
  });

  it('generates descending keyset SQL for cursor pagination', async () => {
    capturedQueries.length = 0;
    const first = await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-18T10:00:00.000Z',
      createdTo: '2026-12-18T12:00:00.000Z',
      limit: 2,
    });

    capturedQueries.length = 0;
    await service.listAuditLogs({
      actorUserId: IDS.actor,
      createdFrom: '2026-12-18T10:00:00.000Z',
      createdTo: '2026-12-18T12:00:00.000Z',
      limit: 2,
      cursor: first.pagination.nextCursor ?? undefined,
    });

    const listQuery = capturedQueries.find((entry) =>
      entry.sql.includes('from "audit_logs"'),
    );
    expect(listQuery).toBeDefined();
    expect(listQuery?.sql).toContain('inner join "users"');
    expect(listQuery?.sql).toContain('"audit_logs"."created_at" <');
    expect(listQuery?.sql).toContain('"audit_logs"."created_at" =');
    expect(listQuery?.sql).toContain('"audit_logs"."id" <');
    expect(listQuery?.sql).toContain(
      'order by "audit_logs"."created_at" desc, "audit_logs"."id" desc',
    );
    expect(listQuery?.sql).not.toContain('password_hash');
  });
});

async function seedAuditLogIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  const now = new Date('2026-12-18T12:00:00.000Z');

  await db
    .insert(users)
    .values([
      userRow(
        IDS.actor,
        'Audit Actor',
        'audit.actor@resqgrid.test',
        '+14155556101',
      ),
      userRow(
        IDS.otherActor,
        'Audit Other Actor',
        'audit.other@resqgrid.test',
        '+14155556102',
      ),
      userRow(
        IDS.emptyActor,
        'Audit Empty Actor',
        'audit.empty@resqgrid.test',
        '+14155556103',
      ),
      userRow(
        IDS.targetUser,
        'Audit Target',
        'audit.target@resqgrid.test',
        '+14155556104',
      ),
    ]);

  if (ACTION_LOG_IDS.length !== ADMIN_AUDIT_LOG_ACTIONS.length) {
    throw new Error('ACTION_LOG_IDS must cover every audit action');
  }

  await db.insert(auditLogs).values([
    auditRow({
      id: IDS.newest,
      actorUserId: IDS.actor,
      action: 'USER_SUSPENDED',
      resourceType: 'USER',
      resourceId: IDS.targetUser,
      createdAt: new Date('2026-12-18T12:00:00.000Z'),
      beforeState: { status: 'ACTIVE' },
      afterState: { status: 'SUSPENDED' },
    }),
    auditRow({
      id: IDS.middleHighId,
      actorUserId: IDS.actor,
      action: 'USER_REACTIVATED',
      resourceType: 'USER',
      resourceId: IDS.targetUser,
      createdAt: new Date('2026-12-18T11:00:00.000Z'),
      beforeState: { status: 'SUSPENDED' },
      afterState: { status: 'ACTIVE' },
    }),
    auditRow({
      id: IDS.middleLowId,
      actorUserId: IDS.actor,
      action: 'ORGANIZATION_APPROVED',
      resourceType: 'ORGANIZATION',
      resourceId: IDS.organization,
      createdAt: new Date('2026-12-18T11:00:00.000Z'),
      beforeState: { status: 'PENDING_VERIFICATION' },
      afterState: { status: 'ACTIVE' },
    }),
    auditRow({
      id: IDS.oldest,
      actorUserId: IDS.actor,
      action: 'ORGANIZATION_SUSPENDED',
      resourceType: 'ORGANIZATION',
      resourceId: IDS.organization,
      createdAt: new Date('2026-12-18T10:00:00.000Z'),
      beforeState: { status: 'ACTIVE' },
      afterState: { status: 'SUSPENDED' },
    }),
    auditRow({
      id: IDS.otherActorLog,
      actorUserId: IDS.otherActor,
      action: 'JOIN_REQUEST_REJECTED',
      resourceType: 'ORGANIZATION_JOIN_REQUEST',
      resourceId: IDS.joinRequest,
      createdAt: now,
      beforeState: { status: 'PENDING' },
      afterState: { status: 'REJECTED' },
    }),
    auditRow({
      id: IDS.sanitized,
      actorUserId: IDS.actor,
      action: 'MEMBERSHIP_REMOVED',
      resourceType: 'MEMBERSHIP',
      resourceId: IDS.sanitized,
      createdAt: new Date('2026-12-15T10:00:00.000Z'),
      beforeState: {
        status: 'ACTIVE',
        role: 'MEMBER',
        passwordHash: 'should-never-leak',
        otp: '123456',
        token: 'secret-token',
        nested: { status: 'ACTIVE' },
      },
      afterState: {
        status: 'INACTIVE',
        role: 'MEMBER',
        sessionToken: 'session-secret',
      },
      metadata: {
        organizationId: IDS.organization,
        passwordHash: 'should-never-leak',
        nested: { organizationId: 'nope' },
      },
    }),
    auditRow({
      id: IDS.nullSnapshot,
      actorUserId: IDS.actor,
      action: 'MEMBERSHIP_LEFT',
      resourceType: 'MEMBERSHIP',
      resourceId: IDS.nullSnapshot,
      createdAt: new Date('2026-12-15T09:00:00.000Z'),
      beforeState: null,
      afterState: null,
      metadata: null,
    }),
    auditRow({
      id: IDS.boundaryFrom,
      actorUserId: IDS.actor,
      action: 'JOIN_REQUEST_APPROVED',
      resourceType: 'ORGANIZATION_JOIN_REQUEST',
      resourceId: IDS.otherJoinRequest,
      createdAt: new Date('2026-12-17T08:00:00.000Z'),
      beforeState: { status: 'PENDING' },
      afterState: { status: 'APPROVED', assignedRole: 'MEMBER' },
    }),
    auditRow({
      id: IDS.boundaryTo,
      actorUserId: IDS.actor,
      action: 'ORGANIZATION_REJECTED',
      resourceType: 'ORGANIZATION',
      resourceId: IDS.otherOrganization,
      createdAt: new Date('2026-12-17T09:00:00.000Z'),
      beforeState: { status: 'PENDING_VERIFICATION' },
      afterState: { status: 'REJECTED' },
    }),
    ...ADMIN_AUDIT_LOG_ACTIONS.map((action, index) =>
      auditRow({
        id: ACTION_LOG_IDS[index],
        actorUserId: IDS.actor,
        action,
        resourceType: resourceTypeForAction(action),
        resourceId: IDS.targetUser,
        createdAt: new Date(
          `2026-12-16T${String(index).padStart(2, '0')}:00:00.000Z`,
        ),
        beforeState: { status: 'ACTIVE' },
        afterState: { status: 'SUSPENDED' },
        metadata:
          resourceTypeForAction(action) === 'MEMBERSHIP'
            ? { organizationId: IDS.organization }
            : null,
      }),
    ),
  ]);
}

function userRow(id: string, fullName: string, email: string, phone: string) {
  const now = new Date('2026-12-18T12:00:00.000Z');
  return {
    id,
    fullName,
    email,
    phone,
    passwordHash: id === IDS.actor ? 'hash-audit-actor' : `hash-${id}`,
    platformRole: 'USER' as const,
    status: 'ACTIVE' as const,
    otpVerifiedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

function auditRow(input: {
  id: string;
  actorUserId: string;
  action: (typeof ADMIN_AUDIT_LOG_ACTIONS)[number];
  resourceType: ReturnType<typeof resourceTypeForAction>;
  resourceId: string;
  createdAt: Date;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}) {
  return {
    id: input.id,
    actorUserId: input.actorUserId,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    beforeState: input.beforeState,
    afterState: input.afterState,
    metadata: input.metadata ?? null,
    createdAt: input.createdAt,
  };
}

function resourceTypeForAction(
  action: (typeof ADMIN_AUDIT_LOG_ACTIONS)[number],
):
  | 'USER'
  | 'ORGANIZATION'
  | 'ORGANIZATION_JOIN_REQUEST'
  | 'MEMBERSHIP'
  | 'DONATION'
  | 'DONATION_REQUEST' {
  if (action.startsWith('DONATION_REQUEST_')) {
    return 'DONATION_REQUEST';
  }
  if (action.startsWith('DONATION_')) {
    return 'DONATION';
  }
  if (action.startsWith('USER_')) {
    return 'USER';
  }
  if (action.startsWith('ORGANIZATION_')) {
    return 'ORGANIZATION';
  }
  if (action.startsWith('JOIN_REQUEST_')) {
    return 'ORGANIZATION_JOIN_REQUEST';
  }
  return 'MEMBERSHIP';
}

async function cleanupAuditLogIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db
    .delete(auditLogs)
    .where(inArray(auditLogs.actorUserId, [...USER_IDS]));
  await db.delete(users).where(inArray(users.id, [...USER_IDS]));
}
