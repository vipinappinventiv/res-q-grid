import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../../config/env.validation';
import {
  JOIN_REQUEST_ALREADY_MEMBER_MESSAGE,
  JOIN_REQUEST_DUPLICATE_PENDING_MESSAGE,
  JOIN_REQUEST_FORBIDDEN_MESSAGE,
  JOIN_REQUEST_NOT_FOUND_MESSAGE,
  JOIN_REQUEST_NOT_JOINABLE_MESSAGE,
  JOIN_REQUEST_ORG_NOT_ACTIVE_MESSAGE,
  JOIN_REQUEST_STATE_CONFLICT_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import type {
  AuditLogsService,
  RecordAuditLogInput,
} from '../../audit-logs/audit-logs.service';
import type { AuthenticatedSessionContext } from '../../auth/session-auth.types';
import { OrganizationJoinRequestsService } from './organization-join-requests.service';

const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

describe('OrganizationJoinRequestsService', () => {
  const auth = authContext('user-requester');
  const ownerAuth = authContext('user-owner');

  describe('submit', () => {
    it('creates a pending request when the organization is joinable', async () => {
      const createdAt = new Date('2026-12-17T10:00:00.000Z');
      const { service, inserts } = buildService({
        organization: { id: 'org-1', type: 'NGO', status: 'ACTIVE' },
        activeMembership: undefined,
        insertResult: {
          id: 'req-1',
          organizationId: 'org-1',
          status: 'PENDING',
          message: 'Hello',
          createdAt,
        },
      });

      await expect(service.submit(auth, 'org-1', 'Hello')).resolves.toEqual({
        request: {
          id: 'req-1',
          organizationId: 'org-1',
          status: 'PENDING',
          message: 'Hello',
          createdAt,
        },
      });
      expect(inserts).toHaveLength(1);
    });

    it('allows omitted/null messages', async () => {
      const { service } = buildService({
        organization: { id: 'org-1', type: 'NGO', status: 'ACTIVE' },
        activeMembership: undefined,
        insertResult: {
          id: 'req-1',
          organizationId: 'org-1',
          status: 'PENDING',
          message: null,
          createdAt: new Date(),
        },
      });

      await expect(service.submit(auth, 'org-1', null)).resolves.toMatchObject({
        request: { message: null },
      });
    });

    it('rejects nonexistent organizations', async () => {
      const { service } = buildService({
        organization: undefined,
        activeMembership: undefined,
      });

      await expect(service.submit(auth, 'org-missing', 'Hi')).rejects.toThrow(
        ORGANIZATION_NOT_FOUND_MESSAGE,
      );
    });

    it.each([
      { type: 'NGO', status: 'PENDING_VERIFICATION' },
      { type: 'NGO', status: 'REJECTED' },
      { type: 'NGO', status: 'SUSPENDED' },
      { type: 'HOUSEHOLD', status: 'ACTIVE' },
    ])(
      'rejects non-joinable organizations ($type / $status)',
      async ({ type, status }) => {
        const { service } = buildService({
          organization: { id: 'org-1', type, status },
          activeMembership: undefined,
        });

        await expect(service.submit(auth, 'org-1', 'Hi')).rejects.toThrow(
          JOIN_REQUEST_NOT_JOINABLE_MESSAGE,
        );
        await expect(
          service.submit(auth, 'org-1', 'Hi'),
        ).rejects.toBeInstanceOf(NotFoundException);
      },
    );

    it('rejects active members', async () => {
      const { service } = buildService({
        organization: { id: 'org-1', type: 'NGO', status: 'ACTIVE' },
        activeMembership: { id: 'mem-1', role: 'MEMBER' },
      });

      await expect(service.submit(auth, 'org-1', 'Hi')).rejects.toThrow(
        JOIN_REQUEST_ALREADY_MEMBER_MESSAGE,
      );
    });

    it('allows users with only historical inactive membership', async () => {
      const { service, inserts } = buildService({
        organization: { id: 'org-1', type: 'NGO', status: 'ACTIVE' },
        activeMembership: undefined,
        insertResult: {
          id: 'req-2',
          organizationId: 'org-1',
          status: 'PENDING',
          message: null,
          createdAt: new Date(),
        },
      });

      await expect(service.submit(auth, 'org-1', null)).resolves.toMatchObject({
        request: { id: 'req-2', status: 'PENDING' },
      });
      expect(inserts).toHaveLength(1);
    });

    it('maps unique violations to conflict', async () => {
      const wrapped = Object.assign(new Error('Failed query'), {
        cause: Object.assign(new Error('duplicate'), { code: '23505' }),
      });
      const { service } = buildService({
        organization: { id: 'org-1', type: 'NGO', status: 'ACTIVE' },
        activeMembership: undefined,
        insertError: wrapped,
      });

      const error = await service.submit(auth, 'org-1', 'Hi').then(
        () => undefined,
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(ConflictException);
      expect(error).toEqual(
        expect.objectContaining({
          message: JOIN_REQUEST_DUPLICATE_PENDING_MESSAGE,
        }),
      );
    });
  });

  describe('listIncoming', () => {
    it('allows OWNER and ADMIN', async () => {
      for (const role of ['OWNER', 'ADMIN'] as const) {
        const { service } = buildService({
          organization: { id: 'org-1', type: 'NGO', status: 'ACTIVE' },
          activeMembership: { id: 'mem-owner', role },
          listRows: [],
        });

        await expect(
          service.listIncoming(ownerAuth, 'org-1', {}),
        ).resolves.toEqual({
          items: [],
          pagination: { limit: 20, hasMore: false, nextCursor: null },
        });
      }
    });

    it('forbids MEMBER and hides non-members', async () => {
      const memberService = buildService({
        organization: { id: 'org-1', type: 'NGO', status: 'ACTIVE' },
        activeMembership: { id: 'mem-1', role: 'MEMBER' },
      }).service;

      await expect(
        memberService.listIncoming(ownerAuth, 'org-1', {}),
      ).rejects.toBeInstanceOf(ForbiddenException);

      const outsiderService = buildService({
        organization: { id: 'org-1', type: 'NGO', status: 'ACTIVE' },
        activeMembership: undefined,
      }).service;

      await expect(
        outsiderService.listIncoming(auth, 'org-1', {}),
      ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
    });
  });

  describe('decide', () => {
    it('rejects assignedRole on REJECT', async () => {
      const { service } = buildService({
        organization: { id: 'org-1', type: 'NGO', status: 'ACTIVE' },
      });

      await expect(
        service.decide(ownerAuth, 'org-1', 'req-1', {
          decision: 'REJECT',
          assignedRole: 'MEMBER',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects APPROVE without assignedRole', async () => {
      const { service } = buildService({
        organization: { id: 'org-1', type: 'NGO', status: 'ACTIVE' },
      });

      await expect(
        service.decide(ownerAuth, 'org-1', 'req-1', {
          decision: 'APPROVE',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('approves and creates a membership for OWNER assigning ADMIN', async () => {
      const reviewedAt = new Date('2026-12-17T10:05:00.000Z');
      jest.useFakeTimers().setSystemTime(reviewedAt);

      const { service, state } = buildDecideService({
        lockedRequest: {
          id: 'req-1',
          organizationId: 'org-1',
          userId: 'user-requester',
          status: 'PENDING',
        },
        organization: { id: 'org-1', status: 'ACTIVE' },
        approver: { id: 'mem-owner', role: 'OWNER' },
        requesterActiveMembership: undefined,
        updatedRequest: {
          id: 'req-1',
          status: 'APPROVED',
          reviewedAt,
          reviewNote: 'Welcome',
        },
        createdMembership: {
          id: 'mem-new',
          role: 'ADMIN',
          status: 'ACTIVE',
        },
      });

      await expect(
        service.decide(ownerAuth, 'org-1', 'req-1', {
          decision: 'APPROVE',
          assignedRole: 'ADMIN',
          reviewNote: 'Welcome',
        }),
      ).resolves.toEqual({
        request: {
          id: 'req-1',
          status: 'APPROVED',
          reviewedAt,
          reviewNote: 'Welcome',
        },
        membership: {
          id: 'mem-new',
          role: 'ADMIN',
          status: 'ACTIVE',
        },
      });
      expect(state.organizationLockCount).toBe(1);
      expect(state.membershipInsertCount).toBe(1);
      expect(state.joinRequestUpdateCount).toBe(1);
      expect(state.auditRecords).toEqual([
        {
          actorUserId: ownerAuth.userId,
          action: 'JOIN_REQUEST_APPROVED',
          resourceType: 'ORGANIZATION_JOIN_REQUEST',
          resourceId: 'req-1',
          beforeState: { status: 'PENDING' },
          afterState: { status: 'APPROVED', assignedRole: 'ADMIN' },
        },
      ]);

      jest.useRealTimers();
    });

    it('forbids ADMIN from assigning ADMIN', async () => {
      const { service } = buildDecideService({
        lockedRequest: {
          id: 'req-1',
          organizationId: 'org-1',
          userId: 'user-requester',
          status: 'PENDING',
        },
        approver: { id: 'mem-admin', role: 'ADMIN' },
        requesterActiveMembership: undefined,
      });

      await expect(
        service.decide(ownerAuth, 'org-1', 'req-1', {
          decision: 'APPROVE',
          assignedRole: 'ADMIN',
        }),
      ).rejects.toThrow(JOIN_REQUEST_FORBIDDEN_MESSAGE);
    });

    it('rejects already processed requests', async () => {
      const { service, state } = buildDecideService({
        lockedRequest: {
          id: 'req-1',
          organizationId: 'org-1',
          userId: 'user-requester',
          status: 'APPROVED',
        },
        approver: { id: 'mem-owner', role: 'OWNER' },
      });

      await expect(
        service.decide(ownerAuth, 'org-1', 'req-1', {
          decision: 'REJECT',
        }),
      ).rejects.toThrow(JOIN_REQUEST_STATE_CONFLICT_MESSAGE);
      expect(state.auditRecords).toEqual([]);
    });

    it('rejects when requester already has an active membership', async () => {
      const { service } = buildDecideService({
        lockedRequest: {
          id: 'req-1',
          organizationId: 'org-1',
          userId: 'user-requester',
          status: 'PENDING',
        },
        organization: { id: 'org-1', status: 'ACTIVE' },
        approver: { id: 'mem-owner', role: 'OWNER' },
        requesterActiveMembership: { id: 'mem-existing', role: 'MEMBER' },
      });

      await expect(
        service.decide(ownerAuth, 'org-1', 'req-1', {
          decision: 'APPROVE',
          assignedRole: 'MEMBER',
        }),
      ).rejects.toThrow(JOIN_REQUEST_ALREADY_MEMBER_MESSAGE);
    });

    it.each([['SUSPENDED'], ['REJECTED'], ['PENDING_VERIFICATION']] as const)(
      'rejects APPROVE when organization is %s without mutating membership or request',
      async (status) => {
        const { service, state } = buildDecideService({
          lockedRequest: {
            id: 'req-1',
            organizationId: 'org-1',
            userId: 'user-requester',
            status: 'PENDING',
          },
          organization: { id: 'org-1', status },
          approver: { id: 'mem-owner', role: 'OWNER' },
          requesterActiveMembership: undefined,
        });

        let thrown: unknown;
        try {
          await service.decide(ownerAuth, 'org-1', 'req-1', {
            decision: 'APPROVE',
            assignedRole: 'MEMBER',
          });
        } catch (error) {
          thrown = error;
        }

        expect(thrown).toBeInstanceOf(ConflictException);
        expect((thrown as ConflictException).message).toBe(
          JOIN_REQUEST_ORG_NOT_ACTIVE_MESSAGE,
        );
        expect(state.membershipInsertCount).toBe(0);
        expect(state.joinRequestUpdateCount).toBe(0);
        expect(state.organizationLockCount).toBe(1);
        expect(state.auditRecords).toEqual([]);
      },
    );

    it.each([['SUSPENDED'], ['REJECTED']] as const)(
      'still allows REJECT when organization is %s',
      async (status) => {
        const reviewedAt = new Date('2026-12-17T10:05:00.000Z');
        jest.useFakeTimers().setSystemTime(reviewedAt);

        const { service, state } = buildDecideService({
          lockedRequest: {
            id: 'req-1',
            organizationId: 'org-1',
            userId: 'user-requester',
            status: 'PENDING',
          },
          organization: { id: 'org-1', status },
          approver: { id: 'mem-owner', role: 'OWNER' },
          updatedRequest: {
            id: 'req-1',
            status: 'REJECTED',
            reviewedAt,
            reviewNote: null,
          },
        });

        await expect(
          service.decide(ownerAuth, 'org-1', 'req-1', {
            decision: 'REJECT',
          }),
        ).resolves.toEqual({
          request: {
            id: 'req-1',
            status: 'REJECTED',
            reviewedAt,
            reviewNote: null,
          },
        });
        expect(state.membershipInsertCount).toBe(0);
        expect(state.joinRequestUpdateCount).toBe(1);
        expect(state.organizationLockCount).toBe(0);
        expect(state.auditRecords).toEqual([
          {
            actorUserId: ownerAuth.userId,
            action: 'JOIN_REQUEST_REJECTED',
            resourceType: 'ORGANIZATION_JOIN_REQUEST',
            resourceId: 'req-1',
            beforeState: { status: 'PENDING' },
            afterState: { status: 'REJECTED' },
          },
        ]);

        jest.useRealTimers();
      },
    );

    it('rolls back approve when audit insertion fails', async () => {
      const reviewedAt = new Date('2026-12-17T10:05:00.000Z');
      jest.useFakeTimers().setSystemTime(reviewedAt);

      const { service, state } = buildDecideService({
        lockedRequest: {
          id: 'req-1',
          organizationId: 'org-1',
          userId: 'user-requester',
          status: 'PENDING',
        },
        organization: { id: 'org-1', status: 'ACTIVE' },
        approver: { id: 'mem-owner', role: 'OWNER' },
        requesterActiveMembership: undefined,
        updatedRequest: {
          id: 'req-1',
          status: 'APPROVED',
          reviewedAt,
          reviewNote: null,
        },
        createdMembership: {
          id: 'mem-new',
          role: 'MEMBER',
          status: 'ACTIVE',
        },
        failAuditRecord: true,
      });

      await expect(
        service.decide(ownerAuth, 'org-1', 'req-1', {
          decision: 'APPROVE',
          assignedRole: 'MEMBER',
        }),
      ).rejects.toThrow('audit insert failed');
      expect(state.membershipInsertCount).toBe(0);
      expect(state.joinRequestUpdateCount).toBe(0);
      expect(state.auditRecords).toEqual([]);

      jest.useRealTimers();
    });
  });

  describe('cancel', () => {
    it('cancels the requester pending request', async () => {
      const { service } = buildCancelService({
        lockedRequest: {
          id: 'req-1',
          organizationId: 'org-1',
          userId: 'user-requester',
          status: 'PENDING',
        },
        updatedRequest: {
          id: 'req-1',
          organizationId: 'org-1',
          status: 'CANCELLED',
          message: 'Hi',
          createdAt: new Date('2026-12-17T10:00:00.000Z'),
        },
      });

      await expect(
        service.cancel(auth, 'org-1', 'req-1'),
      ).resolves.toMatchObject({
        request: { id: 'req-1', status: 'CANCELLED' },
      });
    });

    it('hides requests owned by another user', async () => {
      const { service } = buildCancelService({
        lockedRequest: {
          id: 'req-1',
          organizationId: 'org-1',
          userId: 'someone-else',
          status: 'PENDING',
        },
      });

      await expect(service.cancel(auth, 'org-1', 'req-1')).rejects.toThrow(
        JOIN_REQUEST_NOT_FOUND_MESSAGE,
      );
    });
  });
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

function buildConfig(): ConfigService<AppConfig, true> {
  return {
    get: (key: keyof AppConfig) => {
      if (key === 'SEARCH_CURSOR_HMAC_SECRET') {
        return CURSOR_SECRET;
      }
      throw new Error(`Unexpected config key ${String(key)}`);
    },
  } as unknown as ConfigService<AppConfig, true>;
}

function buildService(options: {
  organization: { id: string; type: string; status: string } | undefined;
  activeMembership?: { id: string; role: string } | undefined;
  insertResult?: {
    id: string;
    organizationId: string;
    status: string;
    message: string | null;
    createdAt: Date;
  };
  insertError?: Error;
  listRows?: unknown[];
  inserts?: unknown[];
}): {
  service: OrganizationJoinRequestsService;
  inserts: unknown[];
} {
  const inserts: unknown[] = options.inserts ?? [];
  let dbSelectCall = 0;

  const tx = {
    execute: jest.fn(() => Promise.resolve([{ pg_advisory_xact_lock: '' }])),
    select: jest.fn(() =>
      createSelectBuilder(
        options.activeMembership === undefined
          ? []
          : [options.activeMembership],
      ),
    ),
    insert: jest.fn(() => ({
      values: jest.fn((values: unknown) => {
        inserts.push(values);
        return {
          returning: jest.fn(() => {
            if (options.insertError) {
              return Promise.reject(options.insertError);
            }
            return Promise.resolve(
              options.insertResult === undefined ? [] : [options.insertResult],
            );
          }),
        };
      }),
    })),
  };

  const db = {
    select: jest.fn(() => {
      dbSelectCall += 1;
      if (dbSelectCall === 1) {
        return createSelectBuilder(
          options.organization === undefined ? [] : [options.organization],
        );
      }
      if (dbSelectCall === 2) {
        return createSelectBuilder(
          options.activeMembership === undefined
            ? []
            : [options.activeMembership],
        );
      }
      return createSelectBuilder(options.listRows ?? []);
    }),
    transaction: jest.fn((callback: (tx: typeof tx) => unknown) =>
      Promise.resolve(callback(tx)),
    ),
  };

  const service = new OrganizationJoinRequestsService(
    { db } as unknown as DatabaseService,
    buildConfig(),
    createAuditLogsMock(),
  );

  return { service, inserts };
}

function createAuditLogsMock(options?: {
  failOnRecord?: boolean;
  records?: RecordAuditLogInput[];
}): AuditLogsService {
  const records = options?.records ?? [];
  return {
    record: jest.fn(
      (_tx: unknown, input: RecordAuditLogInput): Promise<void> => {
        if (options?.failOnRecord) {
          return Promise.reject(new Error('audit insert failed'));
        }
        records.push(input);
        return Promise.resolve();
      },
    ),
  };
}

function buildDecideService(options: {
  lockedRequest?: {
    id: string;
    organizationId: string;
    userId: string;
    status: string;
  };
  organization?: { id: string; status: string };
  approver?: { id: string; role: string };
  requesterActiveMembership?: { id: string; role: string };
  updatedRequest?: {
    id: string;
    status: string;
    reviewedAt: Date;
    reviewNote: string | null;
  };
  createdMembership?: { id: string; role: string; status: string };
  failAuditRecord?: boolean;
}): {
  service: OrganizationJoinRequestsService;
  state: {
    membershipInsertCount: number;
    joinRequestUpdateCount: number;
    organizationLockCount: number;
    auditRecords: RecordAuditLogInput[];
  };
} {
  let selectCount = 0;
  const auditRecords: RecordAuditLogInput[] = [];
  const state = {
    membershipInsertCount: 0,
    joinRequestUpdateCount: 0,
    organizationLockCount: 0,
    auditRecords,
  };

  const tx = {
    execute: jest.fn(() => Promise.resolve([{ pg_advisory_xact_lock: '' }])),
    select: jest.fn(() => {
      selectCount += 1;
      if (selectCount === 1) {
        return createSelectBuilder(
          options.lockedRequest === undefined ? [] : [options.lockedRequest],
        );
      }
      if (selectCount === 2) {
        return createSelectBuilder(
          options.approver === undefined ? [] : [options.approver],
        );
      }
      if (selectCount === 3) {
        return createSelectBuilder(
          options.organization === undefined
            ? [{ id: 'org-1', status: 'ACTIVE' }]
            : [options.organization],
          () => {
            state.organizationLockCount += 1;
          },
        );
      }
      return createSelectBuilder(
        options.requesterActiveMembership === undefined
          ? []
          : [options.requesterActiveMembership],
      );
    }),
    insert: jest.fn(() => ({
      values: jest.fn(() => ({
        returning: jest.fn(() => {
          state.membershipInsertCount += 1;
          return Promise.resolve(
            options.createdMembership === undefined
              ? []
              : [options.createdMembership],
          );
        }),
      })),
    })),
    update: jest.fn(() => ({
      set: jest.fn(() => ({
        where: jest.fn(() => ({
          returning: jest.fn(() => {
            state.joinRequestUpdateCount += 1;
            return Promise.resolve(
              options.updatedRequest === undefined
                ? []
                : [options.updatedRequest],
            );
          }),
        })),
      })),
    })),
  };

  const db = {
    transaction: jest.fn(async (callback: (tx: typeof tx) => unknown) => {
      const snapshot = {
        membershipInsertCount: state.membershipInsertCount,
        joinRequestUpdateCount: state.joinRequestUpdateCount,
      };
      try {
        return await callback(tx);
      } catch (error) {
        // Simulate rollback of row mutations only; lock acquisition still happened.
        state.membershipInsertCount = snapshot.membershipInsertCount;
        state.joinRequestUpdateCount = snapshot.joinRequestUpdateCount;
        throw error;
      }
    }),
  };

  return {
    service: new OrganizationJoinRequestsService(
      { db } as unknown as DatabaseService,
      buildConfig(),
      createAuditLogsMock({
        failOnRecord: options.failAuditRecord,
        records: auditRecords,
      }),
    ),
    state,
  };
}

function buildCancelService(options: {
  lockedRequest?: {
    id: string;
    organizationId: string;
    userId: string;
    status: string;
  };
  updatedRequest?: {
    id: string;
    organizationId: string;
    status: string;
    message: string | null;
    createdAt: Date;
  };
}): { service: OrganizationJoinRequestsService } {
  const tx = {
    select: jest.fn(() =>
      createSelectBuilder(
        options.lockedRequest === undefined ? [] : [options.lockedRequest],
      ),
    ),
    update: jest.fn(() => ({
      set: jest.fn(() => ({
        where: jest.fn(() => ({
          returning: jest.fn(() =>
            Promise.resolve(
              options.updatedRequest === undefined
                ? []
                : [options.updatedRequest],
            ),
          ),
        })),
      })),
    })),
  };

  const db = {
    transaction: jest.fn((callback: (tx: typeof tx) => unknown) =>
      Promise.resolve(callback(tx)),
    ),
  };

  return {
    service: new OrganizationJoinRequestsService(
      { db } as unknown as DatabaseService,
      buildConfig(),
      createAuditLogsMock(),
    ),
  };
}

function createSelectBuilder(rows: unknown[], onForUpdate?: () => void) {
  const builder: {
    from: jest.Mock;
    innerJoin: jest.Mock;
    where: jest.Mock;
    orderBy: jest.Mock;
    limit: jest.Mock;
    for: jest.Mock;
    then: Promise<unknown[]>['then'];
  } = {
    from: jest.fn(() => builder),
    innerJoin: jest.fn(() => builder),
    where: jest.fn(() => builder),
    orderBy: jest.fn(() => builder),
    limit: jest.fn(() => builder),
    for: jest.fn(() => {
      onForUpdate?.();
      return Promise.resolve(rows);
    }),
    then: (onfulfilled, onrejected) =>
      Promise.resolve(rows).then(onfulfilled, onrejected),
  };
  return builder;
}
