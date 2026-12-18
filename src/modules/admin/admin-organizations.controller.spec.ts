import { ListAdminOrganizationsQueryDto } from './dto/list-admin-organizations-query.dto';
import { AdminOrganizationsController } from './admin-organizations.controller';
import type { AdminOrganizationsService } from './organizations/admin-organizations.service';

describe('AdminOrganizationsController', () => {
  let adminOrganizations: {
    listOrganizations: jest.Mock;
    getOrganizationById: jest.Mock;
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
});
