import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, inArray } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import type { AppConfig } from '../../../config/env.validation';
import {
  ADMIN_ORGANIZATIONS_APPROVE_REJECTED_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_APPROVE_SUSPENDED_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE,
  ADMIN_ORGANIZATIONS_REJECT_ACTIVE_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_REJECT_ALREADY_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_REJECT_SUSPENDED_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_STATUS_PENDING_REACTIVATE_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_STATUS_PENDING_SUSPEND_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_STATUS_REJECTED_REACTIVATE_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_STATUS_REJECTED_SUSPEND_CONFLICT_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import type { DatabaseService } from '../../../database/database.service';
import * as schema from '../../../database/schema';
import { auditLogs, organizations, users } from '../../../database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { encodeAdminOrganizationsCursor } from './admin-organizations-cursor';
import { AdminOrganizationsService } from './admin-organizations.service';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

/** Isolates this suite from other orgs already present in the shared database. */
const SEARCH_TOKEN = 'rqgadminorglist';

const IDS = {
  creator: '0f111111-1111-4111-8111-111111111111',
  restaurantPending: '0f222222-2222-4222-8222-222222222221',
  ngoActive: '0f222222-2222-4222-8222-222222222222',
  householdActive: '0f222222-2222-4222-8222-222222222223',
  transportSuspended: '0f222222-2222-4222-8222-222222222224',
  restaurantRejected: '0f222222-2222-4222-8222-222222222225',
  restaurantForReject: '0f222222-2222-4222-8222-222222222226',
  restaurantConcurrent: '0f222222-2222-4222-8222-222222222227',
  restaurantStatusActive: '0f222222-2222-4222-8222-222222222228',
  restaurantStatusSuspended: '0f222222-2222-4222-8222-222222222229',
  restaurantStatusPending: '0f222222-2222-4222-8222-22222222222a',
  restaurantStatusConcurrent: '0f222222-2222-4222-8222-22222222222b',
} as const;

const USER_IDS = [IDS.creator] as const;
const ORGANIZATION_IDS = [
  IDS.restaurantPending,
  IDS.ngoActive,
  IDS.householdActive,
  IDS.transportSuspended,
  IDS.restaurantRejected,
  IDS.restaurantForReject,
  IDS.restaurantConcurrent,
  IDS.restaurantStatusActive,
  IDS.restaurantStatusSuspended,
  IDS.restaurantStatusPending,
  IDS.restaurantStatusConcurrent,
] as const;

describe('AdminOrganizationsService PostgreSQL integration', () => {
  let client: Sql;
  let db: PostgresJsDatabase<typeof schema>;
  let service: AdminOrganizationsService;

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

    service = new AdminOrganizationsService(
      database,
      config,
      new AuditLogsService(),
    );

    await cleanupAdminOrganizationsIntegrationData(db);
    await seedAdminOrganizationsIntegrationData(db);
  }, 60_000);

  afterAll(async () => {
    if (db) {
      await cleanupAdminOrganizationsIntegrationData(db);
    }
    if (client) {
      await client.end({ timeout: 5 });
    }
  }, 60_000);

  it('searches by organization name', async () => {
    const result = await service.listOrganizations({
      q: `${SEARCH_TOKEN} Restaurant Pending`,
    });
    expect(result.items.map((item) => item.id)).toEqual([
      IDS.restaurantPending,
    ]);
  });

  it('filters by type, capability, and status including HOUSEHOLD', async () => {
    const byType = await service.listOrganizations({
      q: SEARCH_TOKEN,
      type: 'HOUSEHOLD',
    });
    expect(byType.items.map((item) => item.id)).toEqual([IDS.householdActive]);

    const byCapability = await service.listOrganizations({
      q: SEARCH_TOKEN,
      capability: 'TRANSPORT',
    });
    expect(byCapability.items.map((item) => item.id)).toEqual([
      IDS.transportSuspended,
    ]);

    const byStatus = await service.listOrganizations({
      q: SEARCH_TOKEN,
      status: 'REJECTED',
    });
    expect(byStatus.items.map((item) => item.id)).toEqual([
      IDS.restaurantRejected,
    ]);
  });

  it('includes all four statuses when no status filter is applied', async () => {
    const result = await service.listOrganizations({ q: SEARCH_TOKEN });
    const statuses = new Set(result.items.map((item) => item.status));
    expect(statuses).toEqual(
      new Set(['PENDING_VERIFICATION', 'ACTIVE', 'REJECTED', 'SUSPENDED']),
    );
    expect(result.items.some((item) => item.type === 'HOUSEHOLD')).toBe(true);
  });

  it('combines filters and paginates with cursors', async () => {
    const firstPage = await service.listOrganizations({
      q: SEARCH_TOKEN,
      capability: 'DONATE',
      limit: 2,
    });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.pagination.hasMore).toBe(true);
    expect(firstPage.pagination.nextCursor).toEqual(expect.any(String));

    const secondPage = await service.listOrganizations({
      q: SEARCH_TOKEN,
      capability: 'DONATE',
      limit: 2,
      cursor: firstPage.pagination.nextCursor ?? undefined,
    });
    expect(secondPage.items.length).toBeGreaterThan(0);
    const firstIds = new Set(firstPage.items.map((item) => item.id));
    expect(secondPage.items.every((item) => !firstIds.has(item.id))).toBe(true);

    await expect(
      service.listOrganizations({ q: SEARCH_TOKEN, cursor: 'broken.cursor' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const anchor = firstPage.items[0];
    expect(anchor).toBeDefined();
    const mismatched = encodeAdminOrganizationsCursor({
      scope: {
        q: SEARCH_TOKEN,
        type: null,
        capability: 'DONATE',
        status: 'ACTIVE',
      },
      createdAt: anchor.createdAt,
      id: anchor.id,
      hmacSecret: CURSOR_SECRET,
    });
    await expect(
      service.listOrganizations({
        q: SEARCH_TOKEN,
        capability: 'DONATE',
        cursor: mismatched,
      }),
    ).rejects.toThrow(ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE);
  });

  it('never returns passwordHash and supports empty results', async () => {
    const result = await service.listOrganizations({ q: SEARCH_TOKEN });
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('hash-');

    const empty = await service.listOrganizations({
      q: `${SEARCH_TOKEN}-missing-zzzz`,
    });
    expect(empty).toEqual({
      items: [],
      pagination: { limit: 20, hasMore: false, nextCursor: null },
    });
  });

  it('returns organization details for every seeded status', async () => {
    const cases = [
      {
        id: IDS.restaurantPending,
        status: 'PENDING_VERIFICATION' as const,
        type: 'RESTAURANT' as const,
      },
      {
        id: IDS.ngoActive,
        status: 'ACTIVE' as const,
        type: 'NGO' as const,
      },
      {
        id: IDS.householdActive,
        status: 'ACTIVE' as const,
        type: 'HOUSEHOLD' as const,
      },
      {
        id: IDS.transportSuspended,
        status: 'SUSPENDED' as const,
        type: 'TRANSPORT_PROVIDER' as const,
      },
      {
        id: IDS.restaurantRejected,
        status: 'REJECTED' as const,
        type: 'RESTAURANT' as const,
      },
    ];

    for (const expected of cases) {
      const result = await service.getOrganizationById(expected.id);
      expect(result).toEqual(
        expect.objectContaining({
          id: expected.id,
          status: expected.status,
          type: expected.type,
          createdByUserId: IDS.creator,
        }),
      );
      expect(JSON.stringify(result)).not.toContain('passwordHash');
      expect(JSON.stringify(result)).not.toContain('hash-');
    }
  });

  it('rejects a missing organization id with HTTP 404', async () => {
    await expect(
      service.getOrganizationById('0f222222-2222-4222-8222-222222222299'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.getOrganizationById('0f222222-2222-4222-8222-222222222299'),
    ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
  });

  it('approves a pending organization and persists approval metadata', async () => {
    const before = await service.getOrganizationById(IDS.restaurantPending);
    expect(before.status).toBe('PENDING_VERIFICATION');
    expect(before.approvedAt).toBeNull();
    expect(before.approvedByUserId).toBeNull();

    const result = await service.approveOrganization(
      IDS.creator,
      IDS.restaurantPending,
    );

    expect(result).toEqual(
      expect.objectContaining({
        id: IDS.restaurantPending,
        status: 'ACTIVE',
        approvedByUserId: IDS.creator,
      }),
    );
    expect(result.approvedAt).toBeInstanceOf(Date);
    expect(result.updatedAt.getTime()).toBeGreaterThan(
      before.updatedAt.getTime(),
    );

    const [persisted] = await db
      .select({
        status: organizations.status,
        approvedAt: organizations.approvedAt,
        approvedByUserId: organizations.approvedByUserId,
      })
      .from(organizations)
      .where(eq(organizations.id, IDS.restaurantPending))
      .limit(1);

    expect(persisted).toEqual(
      expect.objectContaining({
        status: 'ACTIVE',
        approvedByUserId: IDS.creator,
      }),
    );
    expect(persisted?.approvedAt).toBeInstanceOf(Date);

    const auditRows = await db
      .select({
        action: auditLogs.action,
        actorUserId: auditLogs.actorUserId,
        beforeState: auditLogs.beforeState,
        afterState: auditLogs.afterState,
      })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, IDS.restaurantPending),
          eq(auditLogs.action, 'ORGANIZATION_APPROVED'),
        ),
      );
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]?.action).toBe('ORGANIZATION_APPROVED');
    expect(auditRows[0]?.actorUserId).toBe(IDS.creator);
    expect(auditRows[0]?.beforeState).toMatchObject({
      status: 'PENDING_VERIFICATION',
    });
    expect(auditRows[0]?.afterState).toMatchObject({
      status: 'ACTIVE',
      approvedByUserId: IDS.creator,
    });
  });

  it('is idempotent for an already approved ACTIVE organization', async () => {
    const before = await service.getOrganizationById(IDS.ngoActive);
    expect(before.status).toBe('ACTIVE');
    expect(before.approvedAt).toBeInstanceOf(Date);
    expect(before.approvedByUserId).toBe(IDS.creator);

    const result = await service.approveOrganization(
      IDS.creator,
      IDS.ngoActive,
    );

    expect(result).toEqual(
      expect.objectContaining({
        id: IDS.ngoActive,
        status: 'ACTIVE',
        approvedAt: before.approvedAt,
        approvedByUserId: IDS.creator,
        updatedAt: before.updatedAt,
      }),
    );

    const auditRows = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, IDS.ngoActive),
          eq(auditLogs.action, 'ORGANIZATION_APPROVED'),
        ),
      );
    expect(auditRows).toEqual([]);
  });

  it('repairs ACTIVE organizations missing approval metadata', async () => {
    const before = await service.getOrganizationById(IDS.householdActive);
    expect(before.status).toBe('ACTIVE');
    expect(before.approvedAt).toBeNull();
    expect(before.approvedByUserId).toBeNull();

    const result = await service.approveOrganization(
      IDS.creator,
      IDS.householdActive,
    );

    expect(result).toEqual(
      expect.objectContaining({
        id: IDS.householdActive,
        status: 'ACTIVE',
        approvedByUserId: IDS.creator,
      }),
    );
    expect(result.approvedAt).toBeInstanceOf(Date);

    const auditRows = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, IDS.householdActive),
          eq(auditLogs.action, 'ORGANIZATION_APPROVED'),
        ),
      );
    expect(auditRows).toHaveLength(1);
  });

  it('rejects REJECTED and SUSPENDED organizations with HTTP 409', async () => {
    await expect(
      service.approveOrganization(IDS.creator, IDS.restaurantRejected),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.approveOrganization(IDS.creator, IDS.restaurantRejected),
    ).rejects.toThrow(ADMIN_ORGANIZATIONS_APPROVE_REJECTED_CONFLICT_MESSAGE);

    await expect(
      service.approveOrganization(IDS.creator, IDS.transportSuspended),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.approveOrganization(IDS.creator, IDS.transportSuspended),
    ).rejects.toThrow(ADMIN_ORGANIZATIONS_APPROVE_SUSPENDED_CONFLICT_MESSAGE);
  });

  it('rejects approving a missing organization with HTTP 404', async () => {
    await expect(
      service.approveOrganization(
        IDS.creator,
        '0f222222-2222-4222-8222-222222222299',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.approveOrganization(
        IDS.creator,
        '0f222222-2222-4222-8222-222222222299',
      ),
    ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
  });

  it('rejects a pending organization by status only', async () => {
    const before = await service.getOrganizationById(IDS.restaurantForReject);
    expect(before.status).toBe('PENDING_VERIFICATION');
    expect(before.approvedAt).toBeNull();
    expect(before.approvedByUserId).toBeNull();

    const result = await service.rejectOrganization(
      IDS.creator,
      IDS.restaurantForReject,
    );

    expect(result).toEqual(
      expect.objectContaining({
        id: IDS.restaurantForReject,
        status: 'REJECTED',
        approvedAt: null,
        approvedByUserId: null,
      }),
    );
    expect(result.updatedAt.getTime()).toBeGreaterThan(
      before.updatedAt.getTime(),
    );
    expect(JSON.stringify(result)).not.toContain('rejectionReason');
    expect(JSON.stringify(result)).not.toContain('rejectedAt');
    expect(JSON.stringify(result)).not.toContain('rejectedByUserId');

    const details = await service.getOrganizationById(IDS.restaurantForReject);
    expect(details.status).toBe('REJECTED');
    expect(JSON.stringify(details)).not.toContain('rejectionReason');

    const listed = await service.listOrganizations({
      q: `${SEARCH_TOKEN} Restaurant For Reject`,
    });
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.status).toBe('REJECTED');
    expect(JSON.stringify(listed)).not.toContain('rejectionReason');

    const auditRows = await db
      .select({
        action: auditLogs.action,
        beforeState: auditLogs.beforeState,
        afterState: auditLogs.afterState,
        actorUserId: auditLogs.actorUserId,
      })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, IDS.restaurantForReject),
          eq(auditLogs.action, 'ORGANIZATION_REJECTED'),
        ),
      );
    expect(auditRows).toEqual([
      expect.objectContaining({
        action: 'ORGANIZATION_REJECTED',
        actorUserId: IDS.creator,
        beforeState: { status: 'PENDING_VERIFICATION' },
        afterState: { status: 'REJECTED' },
      }),
    ]);
  });

  it('returns 409 on repeated rejection', async () => {
    await expect(
      service.rejectOrganization(IDS.creator, IDS.restaurantForReject),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.rejectOrganization(IDS.creator, IDS.restaurantForReject),
    ).rejects.toThrow(ADMIN_ORGANIZATIONS_REJECT_ALREADY_CONFLICT_MESSAGE);
  });

  it('cannot approve an organization after rejection', async () => {
    await expect(
      service.approveOrganization(IDS.creator, IDS.restaurantForReject),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.approveOrganization(IDS.creator, IDS.restaurantForReject),
    ).rejects.toThrow(ADMIN_ORGANIZATIONS_APPROVE_REJECTED_CONFLICT_MESSAGE);
  });

  it('returns 409 when rejecting ACTIVE or SUSPENDED organizations', async () => {
    await expect(
      service.rejectOrganization(IDS.creator, IDS.ngoActive),
    ).rejects.toThrow(ADMIN_ORGANIZATIONS_REJECT_ACTIVE_CONFLICT_MESSAGE);

    await expect(
      service.rejectOrganization(IDS.creator, IDS.transportSuspended),
    ).rejects.toThrow(ADMIN_ORGANIZATIONS_REJECT_SUSPENDED_CONFLICT_MESSAGE);
  });

  it('keeps concurrent approve and reject results consistent', async () => {
    const outcomes = await Promise.allSettled([
      service.approveOrganization(IDS.creator, IDS.restaurantConcurrent),
      service.rejectOrganization(IDS.creator, IDS.restaurantConcurrent),
    ]);

    expect(outcomes.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(outcomes.filter((item) => item.status === 'rejected')).toHaveLength(
      1,
    );

    const finalState = await service.getOrganizationById(
      IDS.restaurantConcurrent,
    );

    if (finalState.status === 'ACTIVE') {
      expect(finalState.approvedAt).toBeInstanceOf(Date);
      expect(finalState.approvedByUserId).toBe(IDS.creator);
    } else {
      expect(finalState.status).toBe('REJECTED');
      expect(finalState.approvedAt).toBeNull();
      expect(finalState.approvedByUserId).toBeNull();
    }
    expect(JSON.stringify(finalState)).not.toContain('rejectionReason');
  });

  it('suspends and reactivates organizations with idempotent repeats', async () => {
    const before = await service.getOrganizationById(
      IDS.restaurantStatusActive,
    );
    expect(before.status).toBe('ACTIVE');
    expect(before.approvedAt).toBeInstanceOf(Date);
    expect(before.approvedByUserId).toBe(IDS.creator);

    const suspended = await service.updateOrganizationStatus(
      IDS.creator,
      IDS.restaurantStatusActive,
      'SUSPEND',
    );
    expect(suspended.status).toBe('SUSPENDED');
    expect(suspended.approvedAt).toEqual(before.approvedAt);
    expect(suspended.approvedByUserId).toBe(IDS.creator);
    expect(suspended.updatedAt.getTime()).toBeGreaterThan(
      before.updatedAt.getTime(),
    );

    const suspendAudits = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, IDS.restaurantStatusActive),
          eq(auditLogs.action, 'ORGANIZATION_SUSPENDED'),
        ),
      );
    expect(suspendAudits).toHaveLength(1);

    const suspendAgain = await service.updateOrganizationStatus(
      IDS.creator,
      IDS.restaurantStatusActive,
      'SUSPEND',
    );
    expect(suspendAgain.status).toBe('SUSPENDED');
    expect(suspendAgain.updatedAt).toEqual(suspended.updatedAt);
    expect(
      (
        await db
          .select({ id: auditLogs.id })
          .from(auditLogs)
          .where(
            and(
              eq(auditLogs.resourceId, IDS.restaurantStatusActive),
              eq(auditLogs.action, 'ORGANIZATION_SUSPENDED'),
            ),
          )
      ).length,
    ).toBe(1);

    const reactivated = await service.updateOrganizationStatus(
      IDS.creator,
      IDS.restaurantStatusSuspended,
      'REACTIVATE',
    );
    expect(reactivated.status).toBe('ACTIVE');
    expect(reactivated.approvedAt).toBeInstanceOf(Date);
    expect(reactivated.approvedByUserId).toBe(IDS.creator);

    const reactivateAudits = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.resourceId, IDS.restaurantStatusSuspended),
          eq(auditLogs.action, 'ORGANIZATION_REACTIVATED'),
        ),
      );
    expect(reactivateAudits).toHaveLength(1);

    const reactivateAgain = await service.updateOrganizationStatus(
      IDS.creator,
      IDS.restaurantStatusSuspended,
      'REACTIVATE',
    );
    expect(reactivateAgain.status).toBe('ACTIVE');
    expect(reactivateAgain.updatedAt).toEqual(reactivated.updatedAt);
    expect(reactivateAgain.approvedAt).toEqual(reactivated.approvedAt);
  });

  it('returns 409 for PENDING_VERIFICATION and REJECTED status actions', async () => {
    await expect(
      service.updateOrganizationStatus(
        IDS.creator,
        IDS.restaurantStatusPending,
        'SUSPEND',
      ),
    ).rejects.toThrow(
      ADMIN_ORGANIZATIONS_STATUS_PENDING_SUSPEND_CONFLICT_MESSAGE,
    );
    await expect(
      service.updateOrganizationStatus(
        IDS.creator,
        IDS.restaurantStatusPending,
        'REACTIVATE',
      ),
    ).rejects.toThrow(
      ADMIN_ORGANIZATIONS_STATUS_PENDING_REACTIVATE_CONFLICT_MESSAGE,
    );

    await expect(
      service.updateOrganizationStatus(
        IDS.creator,
        IDS.restaurantRejected,
        'SUSPEND',
      ),
    ).rejects.toThrow(
      ADMIN_ORGANIZATIONS_STATUS_REJECTED_SUSPEND_CONFLICT_MESSAGE,
    );
    await expect(
      service.updateOrganizationStatus(
        IDS.creator,
        IDS.restaurantRejected,
        'REACTIVATE',
      ),
    ).rejects.toThrow(
      ADMIN_ORGANIZATIONS_STATUS_REJECTED_REACTIVATE_CONFLICT_MESSAGE,
    );

    const invalidAudits = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        inArray(auditLogs.resourceId, [
          IDS.restaurantStatusPending,
          IDS.restaurantRejected,
        ]),
      );
    expect(invalidAudits).toEqual([]);
  });

  it('keeps concurrent status updates consistent', async () => {
    const outcomes = await Promise.allSettled([
      service.updateOrganizationStatus(
        IDS.creator,
        IDS.restaurantStatusConcurrent,
        'SUSPEND',
      ),
      service.updateOrganizationStatus(
        IDS.creator,
        IDS.restaurantStatusConcurrent,
        'SUSPEND',
      ),
    ]);

    expect(outcomes.every((item) => item.status === 'fulfilled')).toBe(true);

    const finalState = await service.getOrganizationById(
      IDS.restaurantStatusConcurrent,
    );
    expect(finalState.status).toBe('SUSPENDED');
    expect(finalState.approvedByUserId).toBe(IDS.creator);
  });

  it('rolls back organization approve when audit insertion fails (real PostgreSQL)', async () => {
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
    const failingService = new AdminOrganizationsService(
      database,
      config,
      failingAuditLogs,
    );

    await expect(
      failingService.approveOrganization(
        IDS.creator,
        IDS.restaurantStatusPending,
      ),
    ).rejects.toThrow('audit insert failed');

    const [orgRow] = await db
      .select({
        status: organizations.status,
        approvedAt: organizations.approvedAt,
        approvedByUserId: organizations.approvedByUserId,
      })
      .from(organizations)
      .where(eq(organizations.id, IDS.restaurantStatusPending))
      .limit(1);
    expect(orgRow).toEqual(
      expect.objectContaining({
        status: 'PENDING_VERIFICATION',
        approvedAt: null,
        approvedByUserId: null,
      }),
    );

    const auditRows = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(eq(auditLogs.resourceId, IDS.restaurantStatusPending));
    expect(auditRows).toEqual([]);
  });
});

async function seedAdminOrganizationsIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  const now = new Date('2026-12-17T12:00:00.000Z');

  await db.insert(users).values({
    id: IDS.creator,
    fullName: `${SEARCH_TOKEN} Creator`,
    email: `${SEARCH_TOKEN}.creator@example.com`,
    phone: '+14155553001',
    passwordHash: 'hash-creator',
    platformRole: 'USER',
    status: 'ACTIVE',
    otpVerifiedAt: now,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(organizations).values([
    {
      id: IDS.restaurantPending,
      name: `${SEARCH_TOKEN} Restaurant Pending`,
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'PENDING_VERIFICATION',
      createdByUserId: IDS.creator,
      createdAt: new Date('2026-12-17T12:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.ngoActive,
      name: `${SEARCH_TOKEN} NGO Active`,
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      approvedAt: now,
      approvedByUserId: IDS.creator,
      createdByUserId: IDS.creator,
      createdAt: new Date('2026-12-17T11:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.householdActive,
      name: `${SEARCH_TOKEN} Household Active`,
      type: 'HOUSEHOLD',
      capability: 'DONATE',
      status: 'ACTIVE',
      createdByUserId: IDS.creator,
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.transportSuspended,
      name: `${SEARCH_TOKEN} Transport Suspended`,
      type: 'TRANSPORT_PROVIDER',
      capability: 'TRANSPORT',
      status: 'SUSPENDED',
      createdByUserId: IDS.creator,
      createdAt: new Date('2026-12-17T09:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.restaurantRejected,
      name: `${SEARCH_TOKEN} Restaurant Rejected`,
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'REJECTED',
      createdByUserId: IDS.creator,
      createdAt: new Date('2026-12-17T08:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.restaurantForReject,
      name: `${SEARCH_TOKEN} Restaurant For Reject`,
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'PENDING_VERIFICATION',
      createdByUserId: IDS.creator,
      createdAt: new Date('2026-12-17T07:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.restaurantConcurrent,
      name: `${SEARCH_TOKEN} Restaurant Concurrent`,
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'PENDING_VERIFICATION',
      createdByUserId: IDS.creator,
      createdAt: new Date('2026-12-17T06:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.restaurantStatusActive,
      name: `${SEARCH_TOKEN} Restaurant Status Active`,
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'ACTIVE',
      approvedAt: now,
      approvedByUserId: IDS.creator,
      createdByUserId: IDS.creator,
      createdAt: new Date('2026-12-17T05:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.restaurantStatusSuspended,
      name: `${SEARCH_TOKEN} Restaurant Status Suspended`,
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'SUSPENDED',
      approvedAt: now,
      approvedByUserId: IDS.creator,
      createdByUserId: IDS.creator,
      createdAt: new Date('2026-12-17T04:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.restaurantStatusPending,
      name: `${SEARCH_TOKEN} Restaurant Status Pending`,
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'PENDING_VERIFICATION',
      createdByUserId: IDS.creator,
      createdAt: new Date('2026-12-17T03:00:00.000Z'),
      updatedAt: now,
    },
    {
      id: IDS.restaurantStatusConcurrent,
      name: `${SEARCH_TOKEN} Restaurant Status Concurrent`,
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'ACTIVE',
      approvedAt: now,
      approvedByUserId: IDS.creator,
      createdByUserId: IDS.creator,
      createdAt: new Date('2026-12-17T02:00:00.000Z'),
      updatedAt: now,
    },
  ]);
}

async function cleanupAdminOrganizationsIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db
    .delete(auditLogs)
    .where(inArray(auditLogs.resourceId, [...ORGANIZATION_IDS]));
  await db
    .delete(organizations)
    .where(inArray(organizations.id, [...ORGANIZATION_IDS]));
  await db.delete(users).where(inArray(users.id, [...USER_IDS]));
}
