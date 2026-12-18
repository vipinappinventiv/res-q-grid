import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../../config/env.validation';
import {
  ADMIN_USERS_DEFAULT_PAGE_SIZE,
  ADMIN_USERS_MAX_PAGE_SIZE,
} from '../../../constants/admin-users.constants';
import {
  ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE,
  ADMIN_USERS_CURSOR_INVALID_MESSAGE,
  USER_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import { sessions, users } from '../../../database/schema';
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

  describe('suspendUser', () => {
    const actorId = '99999999-9999-4999-8999-999999999999';
    const targetId = '11111111-1111-4111-8111-111111111111';
    const createdAt = new Date('2026-12-17T10:00:00.000Z');
    const priorRevokedAt = new Date('2026-12-16T10:00:00.000Z');

    it('suspends an active user and revokes only active sessions', async () => {
      const { service, state } = buildSuspendService({
        user: {
          id: targetId,
          fullName: 'Ada Lovelace',
          email: 'ada@example.com',
          phone: '+14155552671',
          platformRole: 'USER',
          status: 'ACTIVE',
          otpVerifiedAt: null,
          profilePicUrl: null,
          createdAt,
          updatedAt: createdAt,
          passwordHash: 'should-never-leak',
        },
        sessions: [
          { id: 'session-active-1', userId: targetId, revokedAt: null },
          { id: 'session-active-2', userId: targetId, revokedAt: null },
          {
            id: 'session-already-revoked',
            userId: targetId,
            revokedAt: priorRevokedAt,
          },
          { id: 'session-other-user', userId: actorId, revokedAt: null },
        ],
      });

      const result = await service.suspendUser(actorId, targetId);

      expect(result).toMatchObject({
        id: targetId,
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'SUSPENDED',
        otpVerifiedAt: null,
        profilePicUrl: null,
        createdAt,
      });
      expect(result.updatedAt).toBeInstanceOf(Date);
      expect(state.user?.status).toBe('SUSPENDED');
      expect(state.sessions[0]?.revokedAt).toBeInstanceOf(Date);
      expect(state.sessions[1]?.revokedAt).toBeInstanceOf(Date);
      expect(state.sessions[2]?.revokedAt).toEqual(priorRevokedAt);
      expect(state.sessions[3]?.revokedAt).toBeNull();
      expect(JSON.stringify(result)).not.toContain('passwordHash');
      expect(JSON.stringify(result)).not.toContain('should-never-leak');
    });

    it('is idempotent for an already suspended user and still clears leftover sessions', async () => {
      const { service, state } = buildSuspendService({
        user: {
          id: targetId,
          fullName: 'Ada Lovelace',
          email: 'ada@example.com',
          phone: '+14155552671',
          platformRole: 'USER',
          status: 'SUSPENDED',
          otpVerifiedAt: null,
          profilePicUrl: null,
          createdAt,
          updatedAt: createdAt,
        },
        sessions: [
          { id: 'session-leftover', userId: targetId, revokedAt: null },
        ],
      });

      const result = await service.suspendUser(actorId, targetId);

      expect(result.status).toBe('SUSPENDED');
      expect(result.updatedAt).toEqual(createdAt);
      expect(state.userUpdateCount).toBe(0);
      expect(state.sessions[0]?.revokedAt).toBeInstanceOf(Date);
    });

    it('rejects self-suspension without opening a transaction', async () => {
      const { service, database } = buildSuspendService({
        user: {
          id: actorId,
          fullName: 'Super Admin',
          email: 'admin@example.com',
          phone: '+14155550000',
          platformRole: 'SUPER_ADMIN',
          status: 'ACTIVE',
          otpVerifiedAt: null,
          profilePicUrl: null,
          createdAt,
          updatedAt: createdAt,
        },
        sessions: [],
      });

      await expect(service.suspendUser(actorId, actorId)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.suspendUser(actorId, actorId)).rejects.toThrow(
        ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE,
      );
      expect(database.db.transaction).not.toHaveBeenCalled();
    });

    it('rejects a missing user with HTTP 404', async () => {
      const { service } = buildSuspendService({
        user: undefined,
        sessions: [],
      });

      await expect(
        service.suspendUser(actorId, targetId),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.suspendUser(actorId, targetId)).rejects.toThrow(
        USER_NOT_FOUND_MESSAGE,
      );
    });

    it('rolls back when session revocation fails', async () => {
      const { service, state } = buildSuspendService({
        user: {
          id: targetId,
          fullName: 'Ada Lovelace',
          email: 'ada@example.com',
          phone: '+14155552671',
          platformRole: 'USER',
          status: 'ACTIVE',
          otpVerifiedAt: null,
          profilePicUrl: null,
          createdAt,
          updatedAt: createdAt,
        },
        sessions: [
          { id: 'session-active-1', userId: targetId, revokedAt: null },
        ],
        failSessionRevoke: true,
      });

      await expect(service.suspendUser(actorId, targetId)).rejects.toThrow(
        'session revoke failed',
      );
      expect(state.user?.status).toBe('ACTIVE');
      expect(state.sessions[0]?.revokedAt).toBeNull();
    });
  });

  describe('reactivateUser', () => {
    const targetId = '11111111-1111-4111-8111-111111111111';
    const createdAt = new Date('2026-12-17T10:00:00.000Z');
    const priorRevokedAt = new Date('2026-12-16T10:00:00.000Z');

    it('reactivates a suspended user without touching sessions', async () => {
      const { service, state } = buildSuspendService({
        user: {
          id: targetId,
          fullName: 'Ada Lovelace',
          email: 'ada@example.com',
          phone: '+14155552671',
          platformRole: 'USER',
          status: 'SUSPENDED',
          otpVerifiedAt: null,
          profilePicUrl: null,
          createdAt,
          updatedAt: createdAt,
          passwordHash: 'should-never-leak',
        },
        sessions: [
          {
            id: 'session-revoked',
            userId: targetId,
            revokedAt: priorRevokedAt,
          },
        ],
      });

      const result = await service.reactivateUser(targetId);

      expect(result).toMatchObject({
        id: targetId,
        platformRole: 'USER',
        status: 'ACTIVE',
        createdAt,
      });
      expect(result.updatedAt).toBeInstanceOf(Date);
      expect(result.updatedAt.getTime()).not.toBe(createdAt.getTime());
      expect(state.user?.status).toBe('ACTIVE');
      expect(state.userUpdateCount).toBe(1);
      expect(state.sessions[0]?.revokedAt).toEqual(priorRevokedAt);
      expect(JSON.stringify(result)).not.toContain('passwordHash');
      expect(JSON.stringify(result)).not.toContain('should-never-leak');
    });

    it('is idempotent for an already active user', async () => {
      const { service, state } = buildSuspendService({
        user: {
          id: targetId,
          fullName: 'Ada Lovelace',
          email: 'ada@example.com',
          phone: '+14155552671',
          platformRole: 'USER',
          status: 'ACTIVE',
          otpVerifiedAt: null,
          profilePicUrl: null,
          createdAt,
          updatedAt: createdAt,
        },
        sessions: [],
      });

      const result = await service.reactivateUser(targetId);

      expect(result.status).toBe('ACTIVE');
      expect(result.updatedAt).toEqual(createdAt);
      expect(state.userUpdateCount).toBe(0);
    });

    it('rejects a missing user with HTTP 404', async () => {
      const { service } = buildSuspendService({
        user: undefined,
        sessions: [],
      });

      await expect(service.reactivateUser(targetId)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(service.reactivateUser(targetId)).rejects.toThrow(
        USER_NOT_FOUND_MESSAGE,
      );
    });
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

type SuspendSession = {
  id: string;
  userId: string;
  revokedAt: Date | null;
};

type SuspendUserRow = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  platformRole: 'USER' | 'SUPER_ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
  otpVerifiedAt: Date | null;
  profilePicUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
  passwordHash?: string;
};

function omitPasswordHash(
  user: SuspendUserRow,
): Omit<SuspendUserRow, 'passwordHash'> {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    platformRole: user.platformRole,
    status: user.status,
    otpVerifiedAt: user.otpVerifiedAt,
    profilePicUrl: user.profilePicUrl,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function buildSuspendService(input: {
  user: SuspendUserRow | undefined;
  sessions: SuspendSession[];
  failSessionRevoke?: boolean;
}): {
  service: AdminUsersService;
  state: {
    user: SuspendUserRow | undefined;
    sessions: SuspendSession[];
    userUpdateCount: number;
  };
  database: { db: { transaction: jest.Mock } };
} {
  const state = {
    user: input.user === undefined ? undefined : { ...input.user },
    sessions: input.sessions.map((session) => ({ ...session })),
    userUpdateCount: 0,
  };

  const database = {
    db: {
      transaction: jest.fn(
        async (
          callback: (tx: {
            select: jest.Mock;
            update: jest.Mock;
          }) => Promise<unknown>,
        ) => {
          const snapshot = {
            user: state.user === undefined ? undefined : { ...state.user },
            sessions: state.sessions.map((session) => ({ ...session })),
            userUpdateCount: state.userUpdateCount,
          };

          const tx = {
            select: jest.fn(() => ({
              from: jest.fn(() => ({
                where: jest.fn(() => ({
                  limit: jest.fn(() => ({
                    for: jest.fn(() =>
                      Promise.resolve(
                        state.user === undefined
                          ? []
                          : [omitPasswordHash(state.user)],
                      ),
                    ),
                  })),
                })),
              })),
            })),
            update: jest.fn((table: unknown) => ({
              set: jest.fn((values: Record<string, unknown>) => ({
                where: jest.fn(() => {
                  if (table === users) {
                    if (state.user === undefined) {
                      return {
                        returning: jest.fn(() => Promise.resolve([])),
                      };
                    }
                    state.userUpdateCount += 1;
                    state.user = {
                      ...state.user,
                      status: values.status as SuspendUserRow['status'],
                      updatedAt: values.updatedAt as Date,
                    };
                    return {
                      returning: jest.fn(() =>
                        Promise.resolve([omitPasswordHash(state.user!)]),
                      ),
                    };
                  }

                  if (table === sessions) {
                    if (input.failSessionRevoke) {
                      throw new Error('session revoke failed');
                    }
                    const revokedAt = values.revokedAt as Date;
                    for (const session of state.sessions) {
                      if (
                        session.userId === state.user?.id &&
                        session.revokedAt === null
                      ) {
                        session.revokedAt = revokedAt;
                      }
                    }
                    return Promise.resolve(undefined);
                  }

                  return Promise.resolve(undefined);
                }),
              })),
            })),
          };

          try {
            return await callback(tx);
          } catch (error) {
            state.user = snapshot.user;
            state.sessions = snapshot.sessions;
            state.userUpdateCount = snapshot.userUpdateCount;
            throw error;
          }
        },
      ),
    },
  };

  const config = {
    get: (key: keyof AppConfig) => {
      if (key === 'SEARCH_CURSOR_HMAC_SECRET') {
        return CURSOR_SECRET;
      }
      throw new Error(`Unexpected config key ${String(key)}`);
    },
  } as unknown as ConfigService<AppConfig, true>;

  return {
    service: new AdminUsersService(
      database as unknown as DatabaseService,
      config,
    ),
    state,
    database,
  };
}
