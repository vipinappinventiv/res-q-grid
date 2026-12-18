import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../../config/env.validation';
import {
  ADMIN_ORGANIZATIONS_DEFAULT_PAGE_SIZE,
  ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE,
} from '../../../constants/admin-organizations.constants';
import {
  ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import {
  encodeAdminOrganizationsCursor,
  type AdminOrganizationsCursorScope,
} from './admin-organizations-cursor';
import { AdminOrganizationsService } from './admin-organizations.service';

const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

describe('AdminOrganizationsService', () => {
  it('returns an empty result set', async () => {
    const { service } = buildService([]);

    await expect(service.listOrganizations({})).resolves.toEqual({
      items: [],
      pagination: {
        limit: ADMIN_ORGANIZATIONS_DEFAULT_PAGE_SIZE,
        hasMore: false,
        nextCursor: null,
      },
    });
  });

  it('maps safe fields and never includes passwordHash', async () => {
    const createdAt = new Date('2026-12-17T10:00:00.000Z');
    const updatedAt = new Date('2026-12-17T11:00:00.000Z');
    const { service } = buildService([
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'ABC Restaurant',
        type: 'RESTAURANT',
        capability: 'DONATE',
        status: 'PENDING_VERIFICATION',
        registrationNumber: null,
        createdByUserId: '11111111-1111-4111-8111-111111111111',
        approvedAt: null,
        approvedByUserId: null,
        createdAt,
        updatedAt,
        passwordHash: 'should-never-leak',
      },
    ]);

    const result = await service.listOrganizations({});
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toEqual({
      id: '22222222-2222-4222-8222-222222222222',
      name: 'ABC Restaurant',
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'PENDING_VERIFICATION',
      registrationNumber: null,
      createdByUserId: '11111111-1111-4111-8111-111111111111',
      approvedAt: null,
      approvedByUserId: null,
      createdAt,
      updatedAt,
    });
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('should-never-leak');
  });

  it('uses the default page size and caps at the maximum', async () => {
    const rows = Array.from(
      { length: ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE + 1 },
      (_, i) => listRow(i),
    );
    const { service, limits } = buildService(rows);

    const defaultPage = await service.listOrganizations({});
    expect(defaultPage.pagination.limit).toBe(
      ADMIN_ORGANIZATIONS_DEFAULT_PAGE_SIZE,
    );
    expect(limits).toContain(ADMIN_ORGANIZATIONS_DEFAULT_PAGE_SIZE + 1);

    const maxPage = await service.listOrganizations({
      limit: ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE,
    });
    expect(maxPage.pagination.limit).toBe(ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE);
    expect(maxPage.pagination.hasMore).toBe(true);
    expect(maxPage.items).toHaveLength(ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE);
    expect(maxPage.pagination.nextCursor).toEqual(expect.any(String));
  });

  it('rejects an invalid cursor', async () => {
    const { service } = buildService([]);

    await expect(
      service.listOrganizations({ cursor: 'not-a-cursor' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.listOrganizations({ cursor: 'not-a-cursor' }),
    ).rejects.toThrow(ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE);
  });

  it('rejects a cursor from a different filter scope', async () => {
    const scope: AdminOrganizationsCursorScope = {
      q: null,
      type: null,
      capability: null,
      status: 'ACTIVE',
    };
    const cursor = encodeAdminOrganizationsCursor({
      scope,
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      id: '22222222-2222-4222-8222-222222222222',
      hmacSecret: CURSOR_SECRET,
    });
    const { service } = buildService([]);

    await expect(
      service.listOrganizations({ status: 'SUSPENDED', cursor }),
    ).rejects.toThrow(ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE);
  });

  it.each([
    ['PENDING_VERIFICATION', 'RESTAURANT', 'DONATE'],
    ['ACTIVE', 'HOUSEHOLD', 'DONATE'],
    ['ACTIVE', 'NGO', 'RECEIVE'],
    ['REJECTED', 'RESTAURANT', 'DONATE'],
    ['SUSPENDED', 'TRANSPORT_PROVIDER', 'TRANSPORT'],
  ] as const)(
    'returns a %s %s organization by id without sensitive fields',
    async (status, type, capability) => {
      const createdAt = new Date('2026-12-17T10:00:00.000Z');
      const updatedAt = new Date('2026-12-17T11:00:00.000Z');
      const organizationId = '22222222-2222-4222-8222-222222222222';
      const { service } = buildService([
        {
          id: organizationId,
          name: 'ABC Organization',
          type,
          capability,
          status,
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: null,
          approvedByUserId: null,
          createdAt,
          updatedAt,
          passwordHash: 'should-never-leak',
        },
      ]);

      const result = await service.getOrganizationById(organizationId);

      expect(result).toEqual({
        id: organizationId,
        name: 'ABC Organization',
        type,
        capability,
        status,
        registrationNumber: null,
        createdByUserId: '11111111-1111-4111-8111-111111111111',
        approvedAt: null,
        approvedByUserId: null,
        createdAt,
        updatedAt,
      });
      expect(JSON.stringify(result)).not.toContain('passwordHash');
      expect(JSON.stringify(result)).not.toContain('should-never-leak');
    },
  );

  it('rejects a missing organization id with HTTP 404', async () => {
    const { service } = buildService([]);

    await expect(
      service.getOrganizationById('22222222-2222-4222-8222-222222222299'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.getOrganizationById('22222222-2222-4222-8222-222222222299'),
    ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
  });
});

function listRow(index: number) {
  const id = `22222222-2222-4222-8222-${String(index).padStart(12, '0')}`;
  const createdAt = new Date(Date.UTC(2026, 0, 1, 0, 0, index));
  return {
    id,
    name: `Org ${index}`,
    type: 'RESTAURANT' as const,
    capability: 'DONATE' as const,
    status: 'ACTIVE' as const,
    registrationNumber: null,
    createdByUserId: '11111111-1111-4111-8111-111111111111',
    approvedAt: null,
    approvedByUserId: null,
    createdAt,
    updatedAt: createdAt,
  };
}

function buildService(rows: unknown[]): {
  service: AdminOrganizationsService;
  limits: number[];
} {
  const limits: number[] = [];
  const builder: {
    from: jest.Mock;
    where: jest.Mock;
    orderBy: jest.Mock;
    limit: jest.Mock;
    then: Promise<unknown[]>['then'];
  } = {
    from: jest.fn(() => builder),
    where: jest.fn(() => builder),
    orderBy: jest.fn(() => builder),
    limit: jest.fn((value: number) => {
      limits.push(value);
      return builder;
    }),
    then: (onfulfilled, onrejected) =>
      Promise.resolve(rows).then(onfulfilled, onrejected),
  };

  const database = {
    db: {
      select: jest.fn(() => builder),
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
    service: new AdminOrganizationsService(database, config),
    limits,
  };
}
