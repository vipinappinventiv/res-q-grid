import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../../config/env.validation';
import {
  ADMIN_USERS_DEFAULT_PAGE_SIZE,
  ADMIN_USERS_MAX_PAGE_SIZE,
} from '../../../constants/admin-users.constants';
import {
  ADMIN_USERS_CURSOR_INVALID_MESSAGE,
  USER_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import {
  encodeAdminUsersCursor,
  type AdminUsersCursorScope,
} from './admin-users-cursor';
import { AdminUsersService } from './admin-users.service';

const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

describe('AdminUsersService', () => {
  it('returns an empty result set', async () => {
    const { service } = buildService([]);

    await expect(service.listUsers({})).resolves.toEqual({
      items: [],
      pagination: {
        limit: ADMIN_USERS_DEFAULT_PAGE_SIZE,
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
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
        profilePicUrl: null,
        createdAt,
        updatedAt,
        passwordHash: 'should-never-leak',
      },
    ]);

    const result = await service.listUsers({});
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toEqual({
      id: '11111111-1111-4111-8111-111111111111',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: null,
      profilePicUrl: null,
      createdAt,
      updatedAt,
    });
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('should-never-leak');
  });

  it('uses the default page size and caps at the maximum', async () => {
    const rows = Array.from({ length: ADMIN_USERS_MAX_PAGE_SIZE + 1 }, (_, i) =>
      listRow(i),
    );
    const { service, limits } = buildService(rows);

    const defaultPage = await service.listUsers({});
    expect(defaultPage.pagination.limit).toBe(ADMIN_USERS_DEFAULT_PAGE_SIZE);
    expect(limits).toContain(ADMIN_USERS_DEFAULT_PAGE_SIZE + 1);

    const maxPage = await service.listUsers({
      limit: ADMIN_USERS_MAX_PAGE_SIZE,
    });
    expect(maxPage.pagination.limit).toBe(ADMIN_USERS_MAX_PAGE_SIZE);
    expect(maxPage.pagination.hasMore).toBe(true);
    expect(maxPage.items).toHaveLength(ADMIN_USERS_MAX_PAGE_SIZE);
    expect(maxPage.pagination.nextCursor).toEqual(expect.any(String));
  });

  it('rejects an invalid cursor', async () => {
    const { service } = buildService([]);

    await expect(
      service.listUsers({ cursor: 'not-a-cursor' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.listUsers({ cursor: 'not-a-cursor' })).rejects.toThrow(
      ADMIN_USERS_CURSOR_INVALID_MESSAGE,
    );
  });

  it('rejects a cursor from a different filter scope', async () => {
    const scope: AdminUsersCursorScope = { q: null, status: 'ACTIVE' };
    const cursor = encodeAdminUsersCursor({
      scope,
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      id: '11111111-1111-4111-8111-111111111111',
      hmacSecret: CURSOR_SECRET,
    });
    const { service } = buildService([]);

    await expect(
      service.listUsers({ status: 'SUSPENDED', cursor }),
    ).rejects.toThrow(ADMIN_USERS_CURSOR_INVALID_MESSAGE);
  });

  it('returns a single user by id without sensitive fields', async () => {
    const createdAt = new Date('2026-12-17T10:00:00.000Z');
    const updatedAt = new Date('2026-12-17T11:00:00.000Z');
    const { service } = buildService([
      {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
        profilePicUrl: null,
        createdAt,
        updatedAt,
        passwordHash: 'should-never-leak',
      },
    ]);

    const result = await service.getUserById(
      '11111111-1111-4111-8111-111111111111',
    );

    expect(result).toEqual({
      id: '11111111-1111-4111-8111-111111111111',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: null,
      profilePicUrl: null,
      createdAt,
      updatedAt,
    });
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('should-never-leak');
  });

  it('rejects a missing user id with HTTP 404', async () => {
    const { service } = buildService([]);

    await expect(
      service.getUserById('11111111-1111-4111-8111-111111111199'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.getUserById('11111111-1111-4111-8111-111111111199'),
    ).rejects.toThrow(USER_NOT_FOUND_MESSAGE);
  });

  it('lists memberships including historical rows without sensitive fields', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const startedAt = new Date('2026-12-01T10:00:00.000Z');
    const endedAt = new Date('2026-12-10T10:00:00.000Z');
    const createdActive = new Date('2026-12-15T10:00:00.000Z');
    const createdInactive = new Date('2026-12-01T10:00:00.000Z');
    const { service } = buildService([
      [{ id: userId }],
      [
        {
          organizationId: '22222222-2222-4222-8222-222222222222',
          organizationName: 'ABC Restaurant',
          organizationType: 'RESTAURANT',
          capability: 'DONATE',
          organizationStatus: 'ACTIVE',
          membershipId: '33333333-3333-4333-8333-333333333333',
          role: 'OWNER',
          membershipStatus: 'ACTIVE',
          startedAt,
          endedAt: null,
          membershipCreatedAt: createdActive,
          registrationNumber: 'should-never-leak',
          passwordHash: 'should-never-leak',
        },
        {
          organizationId: '22222222-2222-4222-8222-222222222223',
          organizationName: 'Old NGO',
          organizationType: 'NGO',
          capability: 'RECEIVE',
          organizationStatus: 'ACTIVE',
          membershipId: '33333333-3333-4333-8333-333333333334',
          role: 'MEMBER',
          membershipStatus: 'INACTIVE',
          startedAt,
          endedAt,
          membershipCreatedAt: createdInactive,
        },
      ],
    ]);

    const result = await service.getUserOrganizations(userId, {});

    expect(result.items).toEqual([
      {
        organizationId: '22222222-2222-4222-8222-222222222222',
        organizationName: 'ABC Restaurant',
        organizationType: 'RESTAURANT',
        capability: 'DONATE',
        organizationStatus: 'ACTIVE',
        membershipId: '33333333-3333-4333-8333-333333333333',
        role: 'OWNER',
        membershipStatus: 'ACTIVE',
        startedAt,
        endedAt: null,
      },
      {
        organizationId: '22222222-2222-4222-8222-222222222223',
        organizationName: 'Old NGO',
        organizationType: 'NGO',
        capability: 'RECEIVE',
        organizationStatus: 'ACTIVE',
        membershipId: '33333333-3333-4333-8333-333333333334',
        role: 'MEMBER',
        membershipStatus: 'INACTIVE',
        startedAt,
        endedAt,
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('registrationNumber');
    expect(JSON.stringify(result)).not.toContain('should-never-leak');
  });

  it('returns an empty membership list for a user with no organizations', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const { service } = buildService([[{ id: userId }], []]);

    await expect(service.getUserOrganizations(userId, {})).resolves.toEqual({
      items: [],
      pagination: {
        limit: ADMIN_USERS_DEFAULT_PAGE_SIZE,
        hasMore: false,
        nextCursor: null,
      },
    });
  });

  it('rejects organizations for a missing user with HTTP 404', async () => {
    const { service } = buildService([[]]);

    await expect(
      service.getUserOrganizations('11111111-1111-4111-8111-111111111199', {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.getUserOrganizations('11111111-1111-4111-8111-111111111199', {}),
    ).rejects.toThrow(USER_NOT_FOUND_MESSAGE);
  });
});

function listRow(index: number) {
  const id = `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`;
  const createdAt = new Date(Date.UTC(2026, 0, 1, 0, 0, index));
  return {
    id,
    fullName: `User ${index}`,
    email: `user${index}@example.com`,
    phone: `+1415555${String(index).padStart(4, '0')}`,
    platformRole: 'USER' as const,
    status: 'ACTIVE' as const,
    otpVerifiedAt: createdAt,
    profilePicUrl: null,
    createdAt,
    updatedAt: createdAt,
  };
}

function buildService(rows: unknown[] | unknown[][]): {
  service: AdminUsersService;
  limits: number[];
} {
  const usesQueuedResultSets =
    rows.length > 0 && Array.isArray((rows as unknown[])[0]);
  const queuedRows = usesQueuedResultSets
    ? (rows as unknown[][]).map((set) => [...set])
    : null;
  const staticRows = usesQueuedResultSets ? null : (rows as unknown[]);
  const limits: number[] = [];

  const database = {
    db: {
      select: jest.fn(() => {
        const currentRows =
          queuedRows !== null
            ? queuedRows.length > 0
              ? queuedRows.shift()!
              : []
            : (staticRows ?? []);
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
          where: jest.fn(() => builder),
          orderBy: jest.fn(() => builder),
          limit: jest.fn((value: number) => {
            limits.push(value);
            return builder;
          }),
          then: (onfulfilled, onrejected) =>
            Promise.resolve(currentRows).then(onfulfilled, onrejected),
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
    service: new AdminUsersService(database, config),
    limits,
  };
}
