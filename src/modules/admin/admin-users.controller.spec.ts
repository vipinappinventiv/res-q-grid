import { ListAdminUsersQueryDto } from './dto/list-admin-users-query.dto';
import { AdminUsersController } from './admin-users.controller';
import type { AdminUsersService } from './users/admin-users.service';

describe('AdminUsersController', () => {
  let adminUsers: { listUsers: jest.Mock };
  let controller: AdminUsersController;

  beforeEach(() => {
    adminUsers = {
      listUsers: jest.fn().mockResolvedValue({
        items: [],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
      }),
    };
    controller = new AdminUsersController(
      adminUsers as unknown as AdminUsersService,
    );
  });

  it('lists users with query filters', async () => {
    const query = Object.assign(new ListAdminUsersQueryDto(), {
      q: 'ada',
      status: 'ACTIVE',
      limit: 10,
      cursor: 'cursor-1',
    });

    await controller.listUsers(query);

    expect(adminUsers.listUsers).toHaveBeenCalledWith(query);
  });
});
