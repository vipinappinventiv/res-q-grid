import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../../config/env.validation';
import {
  ADMIN_AUDIT_LOGS_DEFAULT_PAGE_SIZE,
  ADMIN_AUDIT_LOGS_MAX_PAGE_SIZE,
} from '../../../constants/admin-audit-logs.constants';
import { ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import { encodeAdminAuditLogsCursor } from './admin-audit-logs-cursor';
import { AdminAuditLogsService } from './admin-audit-logs.service';

const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

describe('AdminAuditLogsService', () => {
  it('returns an empty result set', async () => {
    const { service } = buildService([]);

    await expect(service.listAuditLogs({})).resolves.toEqual({
      items: [],
      pagination: {
        limit: ADMIN_AUDIT_LOGS_DEFAULT_PAGE_SIZE,
        hasMore: false,
        nextCursor: null,
      },
    });
  });

  it('maps safe actor fields and sanitizes snapshots', async () => {
    const createdAt = new Date('2026-12-18T10:00:00.000Z');
    const { service, selected } = buildService([
      auditRow({
        id: '44444444-4444-4444-8444-444444444444',
        createdAt,
        beforeState: {
          status: 'ACTIVE',
          passwordHash: 'should-never-leak',
        },
        afterState: {
          status: 'SUSPENDED',
          otp: '123456',
        },
        metadata: {
          organizationId: '22222222-2222-4222-8222-222222222222',
          sessionToken: 'secret-token',
        },
        actorPasswordHash: 'should-never-leak',
      }),
    ]);

    const result = await service.listAuditLogs({});
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toEqual({
      id: '44444444-4444-4444-8444-444444444444',
      action: 'USER_SUSPENDED',
      resourceType: 'USER',
      resourceId: '11111111-1111-4111-8111-111111111111',
      createdAt,
      requestId: null,
      beforeState: { status: 'ACTIVE' },
      afterState: { status: 'SUSPENDED' },
      metadata: { organizationId: '22222222-2222-4222-8222-222222222222' },
      actor: {
        id: '99999999-9999-4999-8999-999999999999',
        fullName: 'Super Admin',
        email: 'admin@example.com',
        platformRole: 'SUPER_ADMIN',
        status: 'ACTIVE',
      },
    });
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('should-never-leak');
    expect(JSON.stringify(result)).not.toContain('sessionToken');
    const projection = selected[0] as Record<string, unknown>;
    expect(projection).toEqual(
      expect.objectContaining({
        actorId: expect.anything() as unknown,
        actorFullName: expect.anything() as unknown,
        actorEmail: expect.anything() as unknown,
        actorPlatformRole: expect.anything() as unknown,
        actorStatus: expect.anything() as unknown,
      }),
    );
    expect(projection).not.toHaveProperty('passwordHash');
    expect(projection).not.toHaveProperty('actorPasswordHash');
  });

  it('uses the default page size and caps at the maximum', async () => {
    const rows = Array.from(
      { length: ADMIN_AUDIT_LOGS_MAX_PAGE_SIZE + 1 },
      (_, i) => auditRow({ idSuffix: i }),
    );
    const { service, limits, orderByCalls } = buildService(rows);

    const defaultPage = await service.listAuditLogs({});
    expect(defaultPage.pagination.limit).toBe(
      ADMIN_AUDIT_LOGS_DEFAULT_PAGE_SIZE,
    );
    expect(limits).toContain(ADMIN_AUDIT_LOGS_DEFAULT_PAGE_SIZE + 1);

    const maxPage = await service.listAuditLogs({
      limit: ADMIN_AUDIT_LOGS_MAX_PAGE_SIZE,
    });
    expect(maxPage.pagination.limit).toBe(ADMIN_AUDIT_LOGS_MAX_PAGE_SIZE);
    expect(maxPage.pagination.hasMore).toBe(true);
    expect(maxPage.items).toHaveLength(ADMIN_AUDIT_LOGS_MAX_PAGE_SIZE);
    expect(maxPage.pagination.nextCursor).toEqual(expect.any(String));
    expect(orderByCalls.length).toBeGreaterThan(0);
  });

  it('applies list filters', async () => {
    const { service, whereCalls } = buildService([]);

    await service.listAuditLogs({
      action: 'MEMBERSHIP_LEFT',
      resourceType: 'MEMBERSHIP',
      resourceId: '33333333-3333-4333-8333-333333333333',
      actorUserId: '11111111-1111-4111-8111-111111111111',
      createdFrom: '2026-12-01T00:00:00.000Z',
      createdTo: '2026-12-18T23:59:59.999Z',
    });

    expect(whereCalls).toHaveLength(1);
    expect(whereCalls[0]).toBeDefined();
  });

  it('rejects an invalid cursor', async () => {
    const { service } = buildService([]);

    await expect(
      service.listAuditLogs({ cursor: 'not-a-cursor' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.listAuditLogs({ cursor: 'not-a-cursor' }),
    ).rejects.toThrow(ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE);
  });

  it('rejects a cursor from a different filter scope', async () => {
    const cursor = encodeAdminAuditLogsCursor({
      scope: {
        action: 'USER_SUSPENDED',
        resourceType: null,
        resourceId: null,
        actorUserId: null,
        createdFrom: null,
        createdTo: null,
      },
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      id: '44444444-4444-4444-8444-444444444444',
      hmacSecret: CURSOR_SECRET,
    });
    const { service } = buildService([]);

    await expect(
      service.listAuditLogs({ action: 'USER_REACTIVATED', cursor }),
    ).rejects.toThrow(ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE);
  });
});

function auditRow(
  overrides: Partial<ReturnType<typeof baseAuditRow>> & {
    idSuffix?: number;
    actorPasswordHash?: string;
  } = {},
) {
  const { idSuffix, actorPasswordHash, ...rest } = overrides;
  return {
    ...baseAuditRow(idSuffix ?? 0),
    ...rest,
    actorPasswordHash,
  };
}

function baseAuditRow(index: number) {
  return {
    id: `44444444-4444-4444-8444-4444444444${String(index).padStart(2, '0')}`,
    action: 'USER_SUSPENDED' as const,
    resourceType: 'USER' as const,
    resourceId: '11111111-1111-4111-8111-111111111111',
    createdAt: new Date('2026-12-18T10:00:00.000Z'),
    requestId: null,
    beforeState: { status: 'ACTIVE' },
    afterState: { status: 'SUSPENDED' },
    metadata: null,
    actorId: '99999999-9999-4999-8999-999999999999',
    actorFullName: 'Super Admin',
    actorEmail: 'admin@example.com',
    actorPlatformRole: 'SUPER_ADMIN' as const,
    actorStatus: 'ACTIVE' as const,
  };
}

function buildService(rows: ReturnType<typeof auditRow>[]): {
  service: AdminAuditLogsService;
  limits: number[];
  whereCalls: unknown[];
  orderByCalls: unknown[];
  selected: unknown[];
} {
  const limits: number[] = [];
  const whereCalls: unknown[] = [];
  const orderByCalls: unknown[] = [];
  const selected: unknown[] = [];

  const database = {
    db: {
      select: jest.fn((projection: unknown) => {
        selected.push(projection);
        const builder: {
          from: jest.Mock;
          innerJoin: jest.Mock;
          where: jest.Mock;
          orderBy: jest.Mock;
          limit: jest.Mock;
          then: Promise<unknown[]>['then'];
        } = {
          from: jest.fn(() => builder),
          innerJoin: jest.fn(() => builder),
          where: jest.fn((clause: unknown) => {
            whereCalls.push(clause);
            return builder;
          }),
          orderBy: jest.fn((...args: unknown[]) => {
            orderByCalls.push(args);
            return builder;
          }),
          limit: jest.fn((value: number) => {
            limits.push(value);
            return builder;
          }),
          then: (onfulfilled, onrejected) =>
            Promise.resolve(rows).then(onfulfilled, onrejected),
        };
        return builder;
      }),
    },
  } as unknown as DatabaseService;

  const config = {
    get: (key: keyof AppConfig) => {
      if (key === 'SEARCH_CURSOR_HMAC_SECRET') {
        return CURSOR_SECRET;
      }
      throw new Error(`Unexpected config key ${String(key)}`);
    },
  } as unknown as ConfigService<AppConfig, true>;

  return {
    service: new AdminAuditLogsService(database, config),
    limits,
    whereCalls,
    orderByCalls,
    selected,
  };
}
