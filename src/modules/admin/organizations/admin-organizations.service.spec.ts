import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../../config/env.validation';
import {
  ADMIN_ORGANIZATIONS_DEFAULT_PAGE_SIZE,
  ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE,
} from '../../../constants/admin-organizations.constants';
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
import { DatabaseService } from '../../../database/database.service';
import { organizations } from '../../../database/schema';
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

  describe('approveOrganization', () => {
    const actorId = '33333333-3333-4333-8333-333333333333';
    const organizationId = '22222222-2222-4222-8222-222222222222';
    const createdAt = new Date('2026-12-17T10:00:00.000Z');
    const priorApprovedAt = new Date('2026-12-16T10:00:00.000Z');
    const priorApproverId = '44444444-4444-4444-8444-444444444444';

    it('approves a PENDING_VERIFICATION organization', async () => {
      const { service, state, database } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'PENDING_VERIFICATION',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: null,
          approvedByUserId: null,
          createdAt,
          updatedAt: createdAt,
        },
      });

      const result = await service.approveOrganization(actorId, organizationId);

      expect(result).toMatchObject({
        id: organizationId,
        name: 'ABC Restaurant',
        status: 'ACTIVE',
        approvedByUserId: actorId,
        createdAt,
      });
      expect(result.approvedAt).toBeInstanceOf(Date);
      expect(result.updatedAt).toBeInstanceOf(Date);
      expect(result.updatedAt.getTime()).not.toBe(createdAt.getTime());
      expect(state.organization?.status).toBe('ACTIVE');
      expect(state.organization?.approvedByUserId).toBe(actorId);
      expect(state.organizationUpdateCount).toBe(1);
      expect(database.db.transaction).toHaveBeenCalledTimes(1);
      expect(state.usedForUpdate).toBe(true);
    });

    it('is idempotent when ACTIVE with complete approval metadata', async () => {
      const { service, state } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: priorApprovedAt,
          approvedByUserId: priorApproverId,
          createdAt,
          updatedAt: createdAt,
        },
      });

      const result = await service.approveOrganization(actorId, organizationId);

      expect(result).toMatchObject({
        status: 'ACTIVE',
        approvedAt: priorApprovedAt,
        approvedByUserId: priorApproverId,
        updatedAt: createdAt,
      });
      expect(state.organizationUpdateCount).toBe(0);
      expect(state.organization?.approvedByUserId).toBe(priorApproverId);
      expect(state.organization?.approvedAt).toEqual(priorApprovedAt);
    });

    it('repairs ACTIVE organizations missing approval metadata', async () => {
      const { service, state } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'Household',
          type: 'HOUSEHOLD',
          capability: 'DONATE',
          status: 'ACTIVE',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: null,
          approvedByUserId: null,
          createdAt,
          updatedAt: createdAt,
        },
      });

      const result = await service.approveOrganization(actorId, organizationId);

      expect(result.status).toBe('ACTIVE');
      expect(result.approvedAt).toBeInstanceOf(Date);
      expect(result.approvedByUserId).toBe(actorId);
      expect(result.updatedAt.getTime()).not.toBe(createdAt.getTime());
      expect(state.organizationUpdateCount).toBe(1);
    });

    it('preserves existing approvedAt when repairing only approvedByUserId', async () => {
      const { service, state } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: priorApprovedAt,
          approvedByUserId: null,
          createdAt,
          updatedAt: createdAt,
        },
      });

      const result = await service.approveOrganization(actorId, organizationId);

      expect(result.approvedAt).toEqual(priorApprovedAt);
      expect(result.approvedByUserId).toBe(actorId);
      expect(state.organizationUpdateCount).toBe(1);
    });

    it('rejects REJECTED organizations with HTTP 409', async () => {
      const { service, state, database } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'REJECTED',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: null,
          approvedByUserId: null,
          createdAt,
          updatedAt: createdAt,
        },
      });

      await expect(
        service.approveOrganization(actorId, organizationId),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(
        service.approveOrganization(actorId, organizationId),
      ).rejects.toThrow(ADMIN_ORGANIZATIONS_APPROVE_REJECTED_CONFLICT_MESSAGE);
      expect(state.organizationUpdateCount).toBe(0);
      expect(database.db.transaction).toHaveBeenCalled();
    });

    it('rejects SUSPENDED organizations with HTTP 409', async () => {
      const { service, state } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'Transport Co',
          type: 'TRANSPORT_PROVIDER',
          capability: 'TRANSPORT',
          status: 'SUSPENDED',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: null,
          approvedByUserId: null,
          createdAt,
          updatedAt: createdAt,
        },
      });

      await expect(
        service.approveOrganization(actorId, organizationId),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(
        service.approveOrganization(actorId, organizationId),
      ).rejects.toThrow(ADMIN_ORGANIZATIONS_APPROVE_SUSPENDED_CONFLICT_MESSAGE);
      expect(state.organizationUpdateCount).toBe(0);
    });

    it('rejects a missing organization with HTTP 404', async () => {
      const { service } = buildMutationService({ organization: undefined });

      await expect(
        service.approveOrganization(actorId, organizationId),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.approveOrganization(actorId, organizationId),
      ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
    });
  });

  describe('rejectOrganization', () => {
    const organizationId = '22222222-2222-4222-8222-222222222222';
    const createdAt = new Date('2026-12-17T10:00:00.000Z');

    it('rejects a PENDING_VERIFICATION organization', async () => {
      const { service, state, database } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'PENDING_VERIFICATION',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: null,
          approvedByUserId: null,
          createdAt,
          updatedAt: createdAt,
        },
      });

      const result = await service.rejectOrganization(organizationId);

      expect(result).toMatchObject({
        id: organizationId,
        status: 'REJECTED',
        approvedAt: null,
        approvedByUserId: null,
      });
      expect(result.updatedAt.getTime()).not.toBe(createdAt.getTime());
      expect(state.organizationUpdateCount).toBe(1);
      expect(database.db.transaction).toHaveBeenCalledTimes(1);
      expect(state.usedForUpdate).toBe(true);
      expect(state.organization?.approvedAt).toBeNull();
      expect(state.organization?.approvedByUserId).toBeNull();
      expect(JSON.stringify(result)).not.toContain('rejectionReason');
      expect(JSON.stringify(result)).not.toContain('rejectedAt');
      expect(JSON.stringify(result)).not.toContain('rejectedByUserId');
    });

    it('returns 409 for ACTIVE organizations', async () => {
      const { service, state } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: createdAt,
          approvedByUserId: '33333333-3333-4333-8333-333333333333',
          createdAt,
          updatedAt: createdAt,
        },
      });

      await expect(
        service.rejectOrganization(organizationId),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(service.rejectOrganization(organizationId)).rejects.toThrow(
        ADMIN_ORGANIZATIONS_REJECT_ACTIVE_CONFLICT_MESSAGE,
      );
      expect(state.organizationUpdateCount).toBe(0);
    });

    it('returns 409 for already REJECTED organizations', async () => {
      const { service, state } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'REJECTED',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: null,
          approvedByUserId: null,
          createdAt,
          updatedAt: createdAt,
        },
      });

      await expect(
        service.rejectOrganization(organizationId),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(service.rejectOrganization(organizationId)).rejects.toThrow(
        ADMIN_ORGANIZATIONS_REJECT_ALREADY_CONFLICT_MESSAGE,
      );
      expect(state.organizationUpdateCount).toBe(0);
      expect(state.organization?.updatedAt).toEqual(createdAt);
    });

    it('returns 409 for SUSPENDED organizations', async () => {
      const { service, state } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'Transport Co',
          type: 'TRANSPORT_PROVIDER',
          capability: 'TRANSPORT',
          status: 'SUSPENDED',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: null,
          approvedByUserId: null,
          createdAt,
          updatedAt: createdAt,
        },
      });

      await expect(
        service.rejectOrganization(organizationId),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(service.rejectOrganization(organizationId)).rejects.toThrow(
        ADMIN_ORGANIZATIONS_REJECT_SUSPENDED_CONFLICT_MESSAGE,
      );
      expect(state.organizationUpdateCount).toBe(0);
    });

    it('rejects a missing organization with HTTP 404', async () => {
      const { service } = buildMutationService({ organization: undefined });

      await expect(
        service.rejectOrganization(organizationId),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.rejectOrganization(organizationId)).rejects.toThrow(
        ORGANIZATION_NOT_FOUND_MESSAGE,
      );
    });
  });

  describe('updateOrganizationStatus', () => {
    const organizationId = '22222222-2222-4222-8222-222222222222';
    const createdAt = new Date('2026-12-17T10:00:00.000Z');
    const approvedAt = new Date('2026-12-16T10:00:00.000Z');
    const approverId = '44444444-4444-4444-8444-444444444444';

    it('suspends an ACTIVE organization', async () => {
      const { service, state, database } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt,
          approvedByUserId: approverId,
          createdAt,
          updatedAt: createdAt,
        },
      });

      const result = await service.updateOrganizationStatus(
        organizationId,
        'SUSPEND',
      );

      expect(result).toMatchObject({
        id: organizationId,
        status: 'SUSPENDED',
        approvedAt,
        approvedByUserId: approverId,
      });
      expect(result.updatedAt.getTime()).not.toBe(createdAt.getTime());
      expect(state.organizationUpdateCount).toBe(1);
      expect(database.db.transaction).toHaveBeenCalledTimes(1);
      expect(state.usedForUpdate).toBe(true);
    });

    it('is idempotent when already SUSPENDED', async () => {
      const { service, state } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'SUSPENDED',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt,
          approvedByUserId: approverId,
          createdAt,
          updatedAt: createdAt,
        },
      });

      const result = await service.updateOrganizationStatus(
        organizationId,
        'SUSPEND',
      );

      expect(result).toMatchObject({
        status: 'SUSPENDED',
        approvedAt,
        approvedByUserId: approverId,
        updatedAt: createdAt,
      });
      expect(state.organizationUpdateCount).toBe(0);
    });

    it('reactivates a SUSPENDED organization without changing approval metadata', async () => {
      const { service, state } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'SUSPENDED',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt,
          approvedByUserId: approverId,
          createdAt,
          updatedAt: createdAt,
        },
      });

      const result = await service.updateOrganizationStatus(
        organizationId,
        'REACTIVATE',
      );

      expect(result).toMatchObject({
        status: 'ACTIVE',
        approvedAt,
        approvedByUserId: approverId,
      });
      expect(result.updatedAt.getTime()).not.toBe(createdAt.getTime());
      expect(state.organizationUpdateCount).toBe(1);
    });

    it('is idempotent when already ACTIVE on REACTIVATE', async () => {
      const { service, state } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt,
          approvedByUserId: approverId,
          createdAt,
          updatedAt: createdAt,
        },
      });

      const result = await service.updateOrganizationStatus(
        organizationId,
        'REACTIVATE',
      );

      expect(result).toMatchObject({
        status: 'ACTIVE',
        approvedAt,
        approvedByUserId: approverId,
        updatedAt: createdAt,
      });
      expect(state.organizationUpdateCount).toBe(0);
    });

    it.each([
      ['SUSPEND', ADMIN_ORGANIZATIONS_STATUS_PENDING_SUSPEND_CONFLICT_MESSAGE],
      [
        'REACTIVATE',
        ADMIN_ORGANIZATIONS_STATUS_PENDING_REACTIVATE_CONFLICT_MESSAGE,
      ],
    ] as const)(
      'returns 409 for PENDING_VERIFICATION on %s',
      async (action, message) => {
        const { service, state } = buildMutationService({
          organization: {
            id: organizationId,
            name: 'ABC Restaurant',
            type: 'RESTAURANT',
            capability: 'DONATE',
            status: 'PENDING_VERIFICATION',
            registrationNumber: null,
            createdByUserId: '11111111-1111-4111-8111-111111111111',
            approvedAt: null,
            approvedByUserId: null,
            createdAt,
            updatedAt: createdAt,
          },
        });

        await expect(
          service.updateOrganizationStatus(organizationId, action),
        ).rejects.toBeInstanceOf(ConflictException);
        await expect(
          service.updateOrganizationStatus(organizationId, action),
        ).rejects.toThrow(message);
        expect(state.organizationUpdateCount).toBe(0);
      },
    );

    it.each([
      ['SUSPEND', ADMIN_ORGANIZATIONS_STATUS_REJECTED_SUSPEND_CONFLICT_MESSAGE],
      [
        'REACTIVATE',
        ADMIN_ORGANIZATIONS_STATUS_REJECTED_REACTIVATE_CONFLICT_MESSAGE,
      ],
    ] as const)('returns 409 for REJECTED on %s', async (action, message) => {
      const { service, state } = buildMutationService({
        organization: {
          id: organizationId,
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'REJECTED',
          registrationNumber: null,
          createdByUserId: '11111111-1111-4111-8111-111111111111',
          approvedAt: null,
          approvedByUserId: null,
          createdAt,
          updatedAt: createdAt,
        },
      });

      await expect(
        service.updateOrganizationStatus(organizationId, action),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(
        service.updateOrganizationStatus(organizationId, action),
      ).rejects.toThrow(message);
      expect(state.organizationUpdateCount).toBe(0);
    });

    it('rejects a missing organization with HTTP 404', async () => {
      const { service } = buildMutationService({ organization: undefined });

      await expect(
        service.updateOrganizationStatus(organizationId, 'SUSPEND'),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.updateOrganizationStatus(organizationId, 'SUSPEND'),
      ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
    });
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

type MutationOrganizationRow = {
  id: string;
  name: string;
  type: 'RESTAURANT' | 'HOUSEHOLD' | 'NGO' | 'TRANSPORT_PROVIDER';
  capability: 'DONATE' | 'RECEIVE' | 'TRANSPORT';
  status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'REJECTED' | 'SUSPENDED';
  registrationNumber: string | null;
  createdByUserId: string;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function buildMutationService(input: {
  organization: MutationOrganizationRow | undefined;
}): {
  service: AdminOrganizationsService;
  state: {
    organization: MutationOrganizationRow | undefined;
    organizationUpdateCount: number;
    usedForUpdate: boolean;
  };
  database: { db: { transaction: jest.Mock } };
} {
  const state = {
    organization:
      input.organization === undefined ? undefined : { ...input.organization },
    organizationUpdateCount: 0,
    usedForUpdate: false,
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
            organization:
              state.organization === undefined
                ? undefined
                : { ...state.organization },
            organizationUpdateCount: state.organizationUpdateCount,
          };

          const tx = {
            select: jest.fn(() => ({
              from: jest.fn(() => ({
                where: jest.fn(() => ({
                  limit: jest.fn(() => ({
                    for: jest.fn((lock: string) => {
                      if (lock === 'update') {
                        state.usedForUpdate = true;
                      }
                      return Promise.resolve(
                        state.organization === undefined
                          ? []
                          : [{ ...state.organization }],
                      );
                    }),
                  })),
                })),
              })),
            })),
            update: jest.fn((table: unknown) => ({
              set: jest.fn((values: Record<string, unknown>) => ({
                where: jest.fn(() => {
                  if (
                    table !== organizations ||
                    state.organization === undefined
                  ) {
                    return {
                      returning: jest.fn(() => Promise.resolve([])),
                    };
                  }

                  state.organizationUpdateCount += 1;
                  state.organization = {
                    ...state.organization,
                    status: values.status as MutationOrganizationRow['status'],
                    approvedAt:
                      'approvedAt' in values
                        ? (values.approvedAt as Date | null)
                        : state.organization.approvedAt,
                    approvedByUserId:
                      'approvedByUserId' in values
                        ? (values.approvedByUserId as string | null)
                        : state.organization.approvedByUserId,
                    updatedAt: values.updatedAt as Date,
                  };

                  return {
                    returning: jest.fn(() =>
                      Promise.resolve([{ ...state.organization! }]),
                    ),
                  };
                }),
              })),
            })),
          };

          try {
            return await callback(tx);
          } catch (error) {
            state.organization = snapshot.organization;
            state.organizationUpdateCount = snapshot.organizationUpdateCount;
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
    service: new AdminOrganizationsService(
      database as unknown as DatabaseService,
      config,
    ),
    state,
    database,
  };
}
