import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../../config/env.validation';
import {
  ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import type { AuthenticatedSessionContext } from '../../auth/session-auth.types';
import { encodeOrganizationMembersCursor } from './organization-members-cursor';
import { OrganizationMembersService } from './organization-members.service';

const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';
const ORG_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_ORG_ID = '22222222-2222-4222-8222-222222222299';
const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const MEMBER_ID = '33333333-3333-4333-8333-333333333331';
const INACTIVE_MEMBER_ID = '33333333-3333-4333-8333-333333333332';

describe('OrganizationMembersService', () => {
  const auth = authContext(ACTOR_ID);

  it.each(['OWNER', 'ADMIN', 'MANAGER', 'OPERATOR', 'MEMBER'] as const)(
    'lists ACTIVE members for role %s with role-aware PII',
    async (role) => {
      const { service } = buildService({
        actor: { role },
        memberRows: [memberRow({ role: 'MEMBER' })],
      });

      const result = await service.listMembers(auth, ORG_ID, {});

      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        membershipId: MEMBER_ID,
        fullName: 'Ada Lovelace',
        role: 'MEMBER',
        status: 'ACTIVE',
      });
      if (role === 'OWNER' || role === 'ADMIN') {
        expect(result.items[0]).toMatchObject({
          email: 'ada@example.com',
          phone: '+14155552671',
          userStatus: 'ACTIVE',
        });
      } else {
        expect(result.items[0]).not.toHaveProperty('email');
        expect(result.items[0]).not.toHaveProperty('phone');
        expect(result.items[0]).not.toHaveProperty('userStatus');
      }
      expect(JSON.stringify(result)).not.toContain('passwordHash');
    },
  );

  it.each(['MANAGER', 'OPERATOR', 'MEMBER'] as const)(
    'forbids INACTIVE and ALL history for %s',
    async (role) => {
      const { service } = buildService({
        actor: { role },
        memberRows: [],
      });

      await expect(
        service.listMembers(auth, ORG_ID, { status: 'INACTIVE' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.listMembers(auth, ORG_ID, { status: 'ALL' }),
      ).rejects.toThrow(ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE);
    },
  );

  it.each(['OWNER', 'ADMIN'] as const)(
    'allows INACTIVE and ALL history for %s with contact fields',
    async (role) => {
      const { service } = buildService({
        actor: { role },
        memberRows: [
          memberRow({
            membershipId: INACTIVE_MEMBER_ID,
            status: 'INACTIVE',
            endedAt: new Date('2026-12-10T10:00:00.000Z'),
          }),
        ],
      });

      const inactive = await service.listMembers(auth, ORG_ID, {
        status: 'INACTIVE',
      });
      expect(inactive.items[0]).toMatchObject({
        status: 'INACTIVE',
        email: 'ada@example.com',
        phone: '+14155552671',
      });

      const all = await service.listMembers(auth, ORG_ID, { status: 'ALL' });
      expect(all.items[0]?.email).toBe('ada@example.com');
    },
  );

  it('rejects non-members with opaque 404', async () => {
    const { service } = buildService({
      actor: undefined,
      memberRows: [],
    });

    await expect(service.listMembers(auth, ORG_ID, {})).rejects.toThrow(
      ORGANIZATION_NOT_FOUND_MESSAGE,
    );
  });

  it('rejects an invalid cursor', async () => {
    const { service } = buildService({
      actor: { role: 'OWNER' },
      memberRows: [],
    });

    await expect(
      service.listMembers(auth, ORG_ID, { cursor: 'not-a-cursor' }),
    ).rejects.toThrow(/cursor/i);
  });

  it('paginates with a scoped signed cursor', async () => {
    const first = memberRow({
      membershipId: '33333333-3333-4333-8333-333333333301',
      createdAt: new Date('2026-12-02T10:00:00.000Z'),
    });
    const second = memberRow({
      membershipId: '33333333-3333-4333-8333-333333333300',
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
    });
    const { service, limits } = buildService({
      actor: { role: 'OWNER' },
      memberRows: [first, second],
    });

    const page = await service.listMembers(auth, ORG_ID, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.pagination.hasMore).toBe(true);
    expect(page.pagination.nextCursor).toEqual(expect.any(String));
    expect(limits).toContain(2);

    const expectedCursor = encodeOrganizationMembersCursor({
      scope: { organizationId: ORG_ID, status: 'ACTIVE' },
      createdAt: first.createdAt,
      id: first.membershipId,
      hmacSecret: CURSOR_SECRET,
    });
    expect(page.pagination.nextCursor).toBe(expectedCursor);
  });

  it('returns ACTIVE membership detail for MEMBER without contacts', async () => {
    const { service } = buildService({
      actor: { role: 'MEMBER' },
      memberRows: [memberRow({ role: 'ADMIN' })],
    });

    const result = await service.getMemberById(auth, ORG_ID, MEMBER_ID);
    expect(result).toMatchObject({
      membershipId: MEMBER_ID,
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    expect(result).not.toHaveProperty('email');
  });

  it('returns INACTIVE detail for OWNER with contacts', async () => {
    const { service } = buildService({
      actor: { role: 'OWNER' },
      memberRows: [
        memberRow({
          membershipId: INACTIVE_MEMBER_ID,
          status: 'INACTIVE',
          endedAt: new Date('2026-12-10T10:00:00.000Z'),
        }),
      ],
    });

    const result = await service.getMemberById(
      auth,
      ORG_ID,
      INACTIVE_MEMBER_ID,
    );
    expect(result).toMatchObject({
      status: 'INACTIVE',
      email: 'ada@example.com',
      phone: '+14155552671',
      userStatus: 'ACTIVE',
    });
  });

  it('forbids INACTIVE detail for MEMBER', async () => {
    const { service } = buildService({
      actor: { role: 'MEMBER' },
      memberRows: [
        memberRow({
          membershipId: INACTIVE_MEMBER_ID,
          status: 'INACTIVE',
          endedAt: new Date('2026-12-10T10:00:00.000Z'),
        }),
      ],
    });

    await expect(
      service.getMemberById(auth, ORG_ID, INACTIVE_MEMBER_ID),
    ).rejects.toThrow(ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE);
  });

  it('returns 404 for missing membership', async () => {
    const { service } = buildService({
      actor: { role: 'OWNER' },
      memberRows: [],
    });

    await expect(
      service.getMemberById(auth, ORG_ID, MEMBER_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns 404 for cross-organization membership lookup when actor is not a member', async () => {
    const { service } = buildService({
      actor: undefined,
      memberRows: [],
    });

    await expect(
      service.getMemberById(auth, OTHER_ORG_ID, MEMBER_ID),
    ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
  });
});

function authContext(userId: string): AuthenticatedSessionContext {
  return {
    userId,
    sessionId: 'session-1',
    user: {
      id: userId,
      fullName: 'Actor',
      email: 'actor@example.com',
      phone: '+14155550000',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };
}

function memberRow(
  overrides: Partial<{
    membershipId: string;
    userId: string;
    role: string;
    status: 'ACTIVE' | 'INACTIVE';
    startedAt: Date;
    endedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    fullName: string;
    email: string;
    phone: string;
    userStatus: 'ACTIVE' | 'SUSPENDED';
  }> = {},
) {
  const createdAt = overrides.createdAt ?? new Date('2026-12-01T10:00:00.000Z');
  return {
    membershipId: overrides.membershipId ?? MEMBER_ID,
    userId: overrides.userId ?? '11111111-1111-4111-8111-111111111199',
    role: overrides.role ?? 'MEMBER',
    status: overrides.status ?? 'ACTIVE',
    startedAt: overrides.startedAt ?? createdAt,
    endedAt: overrides.endedAt ?? null,
    createdAt,
    updatedAt: overrides.updatedAt ?? createdAt,
    fullName: overrides.fullName ?? 'Ada Lovelace',
    email: overrides.email ?? 'ada@example.com',
    phone: overrides.phone ?? '+14155552671',
    userStatus: overrides.userStatus ?? 'ACTIVE',
  };
}

function buildService(input: {
  actor: { role: string } | undefined;
  memberRows: ReturnType<typeof memberRow>[];
}): {
  service: OrganizationMembersService;
  limits: number[];
} {
  const limits: number[] = [];

  const database = {
    db: {
      select: jest.fn(() => {
        let usedInnerJoin = false;
        const builder: {
          from: jest.Mock;
          innerJoin: jest.Mock;
          where: jest.Mock;
          orderBy: jest.Mock;
          limit: jest.Mock;
          then: Promise<unknown[]>['then'];
        } = {
          from: jest.fn(() => builder),
          innerJoin: jest.fn(() => {
            usedInnerJoin = true;
            return builder;
          }),
          where: jest.fn(() => builder),
          orderBy: jest.fn(() => builder),
          limit: jest.fn((value: number) => {
            limits.push(value);
            return builder;
          }),
          then: (onfulfilled, onrejected) => {
            const resolved = usedInnerJoin
              ? input.memberRows
              : input.actor === undefined
                ? []
                : [{ role: input.actor.role }];
            return Promise.resolve(resolved).then(onfulfilled, onrejected);
          },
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
    service: new OrganizationMembersService(
      database,
      config,
      new AuditLogsService(),
    ),
    limits,
  };
}
