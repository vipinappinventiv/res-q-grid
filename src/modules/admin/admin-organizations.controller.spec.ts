import { ListAdminOrganizationsQueryDto } from './dto/list-admin-organizations-query.dto';
import { AdminOrganizationsController } from './admin-organizations.controller';
import type { AdminOrganizationsService } from './organizations/admin-organizations.service';

describe('AdminOrganizationsController', () => {
  let adminOrganizations: { listOrganizations: jest.Mock };
  let controller: AdminOrganizationsController;

  beforeEach(() => {
    adminOrganizations = {
      listOrganizations: jest.fn().mockResolvedValue({
        items: [],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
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
});
