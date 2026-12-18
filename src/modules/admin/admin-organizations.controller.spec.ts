import { ListAdminOrganizationsQueryDto } from './dto/list-admin-organizations-query.dto';
import { UpdateAdminOrganizationStatusDto } from './dto/update-admin-organization-status.dto';
import { AdminOrganizationsController } from './admin-organizations.controller';
import type { AdminOrganizationsService } from './organizations/admin-organizations.service';

describe('AdminOrganizationsController', () => {
  let adminOrganizations: {
    listOrganizations: jest.Mock;
    getOrganizationById: jest.Mock;
    approveOrganization: jest.Mock;
    rejectOrganization: jest.Mock;
    updateOrganizationStatus: jest.Mock;
  };
  let controller: AdminOrganizationsController;

  beforeEach(() => {
    adminOrganizations = {
      listOrganizations: jest.fn().mockResolvedValue({
        items: [],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
      }),
      getOrganizationById: jest.fn().mockResolvedValue({
        id: '22222222-2222-4222-8222-222222222222',
        name: 'ABC Restaurant',
        type: 'RESTAURANT',
        capability: 'DONATE',
        status: 'PENDING_VERIFICATION',
        registrationNumber: null,
        createdByUserId: '11111111-1111-4111-8111-111111111111',
        approvedAt: null,
        approvedByUserId: null,
        createdAt: new Date('2026-12-17T10:00:00.000Z'),
        updatedAt: new Date('2026-12-17T10:00:00.000Z'),
      }),
      approveOrganization: jest.fn().mockResolvedValue({
        id: '22222222-2222-4222-8222-222222222222',
        name: 'ABC Restaurant',
        type: 'RESTAURANT',
        capability: 'DONATE',
        status: 'ACTIVE',
        registrationNumber: null,
        createdByUserId: '11111111-1111-4111-8111-111111111111',
        approvedAt: new Date('2026-12-18T10:00:00.000Z'),
        approvedByUserId: '33333333-3333-4333-8333-333333333333',
        createdAt: new Date('2026-12-17T10:00:00.000Z'),
        updatedAt: new Date('2026-12-18T10:00:00.000Z'),
      }),
      rejectOrganization: jest.fn().mockResolvedValue({
        id: '22222222-2222-4222-8222-222222222222',
        name: 'ABC Restaurant',
        type: 'RESTAURANT',
        capability: 'DONATE',
        status: 'REJECTED',
        registrationNumber: null,
        createdByUserId: '11111111-1111-4111-8111-111111111111',
        approvedAt: null,
        approvedByUserId: null,
        createdAt: new Date('2026-12-17T10:00:00.000Z'),
        updatedAt: new Date('2026-12-18T10:00:00.000Z'),
      }),
      updateOrganizationStatus: jest.fn().mockResolvedValue({
        id: '22222222-2222-4222-8222-222222222222',
        name: 'ABC Restaurant',
        type: 'RESTAURANT',
        capability: 'DONATE',
        status: 'SUSPENDED',
        registrationNumber: null,
        createdByUserId: '11111111-1111-4111-8111-111111111111',
        approvedAt: new Date('2026-12-18T10:00:00.000Z'),
        approvedByUserId: '33333333-3333-4333-8333-333333333333',
        createdAt: new Date('2026-12-17T10:00:00.000Z'),
        updatedAt: new Date('2026-12-18T11:00:00.000Z'),
      }),
    };
    controller = new AdminOrganizationsController(
      adminOrganizations as unknown as AdminOrganizationsService,
    );
  });

  it('lists organizations with query filters', async () => {
    const query = Object.assign(new ListAdminOrganizationsQueryDto(), {
      q: 'restaurant',
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'PENDING_VERIFICATION',
      limit: 10,
      cursor: 'cursor-1',
    });

    await controller.listOrganizations(query);

    expect(adminOrganizations.listOrganizations).toHaveBeenCalledWith(query);
  });

  it('fetches a single organization by id', async () => {
    const organizationId = '22222222-2222-4222-8222-222222222222';

    await controller.getOrganizationById(organizationId);

    expect(adminOrganizations.getOrganizationById).toHaveBeenCalledWith(
      organizationId,
    );
  });

  it('approves an organization with the authenticated actor id', async () => {
    const actorId = '33333333-3333-4333-8333-333333333333';
    const organizationId = '22222222-2222-4222-8222-222222222222';
    const auth = {
      userId: actorId,
      sessionId: 'session-1',
      user: {
        id: actorId,
        fullName: 'Super Admin',
        email: 'admin@example.com',
        phone: '+14155550000',
        platformRole: 'SUPER_ADMIN' as const,
        status: 'ACTIVE' as const,
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };

    const result = await controller.approveOrganization(auth, organizationId);

    expect(adminOrganizations.approveOrganization).toHaveBeenCalledWith(
      actorId,
      organizationId,
    );
    expect(result).toMatchObject({
      id: organizationId,
      status: 'ACTIVE',
      approvedByUserId: actorId,
    });
  });

  it('rejects an organization with the authenticated actor id', async () => {
    const actorId = '33333333-3333-4333-8333-333333333333';
    const organizationId = '22222222-2222-4222-8222-222222222222';
    const auth = {
      userId: actorId,
      sessionId: 'session-1',
      user: {
        id: actorId,
        fullName: 'Super Admin',
        email: 'admin@example.com',
        phone: '+14155550000',
        platformRole: 'SUPER_ADMIN' as const,
        status: 'ACTIVE' as const,
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };

    const result = await controller.rejectOrganization(auth, organizationId);

    expect(adminOrganizations.rejectOrganization).toHaveBeenCalledWith(
      actorId,
      organizationId,
    );
    expect(result).toMatchObject({
      id: organizationId,
      status: 'REJECTED',
      approvedAt: null,
      approvedByUserId: null,
    });
  });

  it('updates organization status and sets the suspend success message', async () => {
    const actorId = '33333333-3333-4333-8333-333333333333';
    const organizationId = '22222222-2222-4222-8222-222222222222';
    const auth = {
      userId: actorId,
      sessionId: 'session-1',
      user: {
        id: actorId,
        fullName: 'Super Admin',
        email: 'admin@example.com',
        phone: '+14155550000',
        platformRole: 'SUPER_ADMIN' as const,
        status: 'ACTIVE' as const,
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };
    const body = Object.assign(new UpdateAdminOrganizationStatusDto(), {
      action: 'SUSPEND',
    });
    const response = { locals: {} as Record<string, unknown> };

    const result = await controller.updateOrganizationStatus(
      auth,
      organizationId,
      body,
      response as never,
    );

    expect(adminOrganizations.updateOrganizationStatus).toHaveBeenCalledWith(
      actorId,
      organizationId,
      'SUSPEND',
    );
    expect(result.status).toBe('SUSPENDED');
    expect(response.locals.responseMessage).toBe(
      'Organization suspended successfully.',
    );
  });

  it('sets the reactivate success message for REACTIVATE', async () => {
    const actorId = '33333333-3333-4333-8333-333333333333';
    const organizationId = '22222222-2222-4222-8222-222222222222';
    const auth = {
      userId: actorId,
      sessionId: 'session-1',
      user: {
        id: actorId,
        fullName: 'Super Admin',
        email: 'admin@example.com',
        phone: '+14155550000',
        platformRole: 'SUPER_ADMIN' as const,
        status: 'ACTIVE' as const,
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };
    adminOrganizations.updateOrganizationStatus.mockResolvedValueOnce({
      id: organizationId,
      name: 'ABC Restaurant',
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'ACTIVE',
      registrationNumber: null,
      createdByUserId: '11111111-1111-4111-8111-111111111111',
      approvedAt: new Date('2026-12-18T10:00:00.000Z'),
      approvedByUserId: '33333333-3333-4333-8333-333333333333',
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      updatedAt: new Date('2026-12-18T11:00:00.000Z'),
    });
    const body = Object.assign(new UpdateAdminOrganizationStatusDto(), {
      action: 'REACTIVATE',
    });
    const response = { locals: {} as Record<string, unknown> };

    await controller.updateOrganizationStatus(
      auth,
      organizationId,
      body,
      response as never,
    );

    expect(adminOrganizations.updateOrganizationStatus).toHaveBeenCalledWith(
      actorId,
      organizationId,
      'REACTIVATE',
    );
    expect(response.locals.responseMessage).toBe(
      'Organization reactivated successfully.',
    );
  });
});
