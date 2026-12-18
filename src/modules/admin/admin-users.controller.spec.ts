import { ListAdminUserOrganizationsQueryDto } from './dto/list-admin-user-organizations-query.dto';
import { ListAdminUsersQueryDto } from './dto/list-admin-users-query.dto';
import { AdminUsersController } from './admin-users.controller';
import type { AdminUsersService } from './users/admin-users.service';

describe('AdminUsersController', () => {
  let adminUsers: {
    listUsers: jest.Mock;
    getUserById: jest.Mock;
    getUserOrganizations: jest.Mock;
    suspendUser: jest.Mock;
    reactivateUser: jest.Mock;
  };
  let controller: AdminUsersController;

  beforeEach(() => {
    adminUsers = {
      listUsers: jest.fn().mockResolvedValue({
        items: [],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
      }),
      getUserById: jest.fn().mockResolvedValue({
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
        profilePicUrl: null,
        createdAt: new Date('2026-12-17T10:00:00.000Z'),
        updatedAt: new Date('2026-12-17T10:00:00.000Z'),
      }),
      getUserOrganizations: jest.fn().mockResolvedValue({
        items: [],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
      }),
      suspendUser: jest.fn().mockResolvedValue({
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'SUSPENDED',
        otpVerifiedAt: null,
        profilePicUrl: null,
        createdAt: new Date('2026-12-17T10:00:00.000Z'),
        updatedAt: new Date('2026-12-18T10:00:00.000Z'),
      }),
      reactivateUser: jest.fn().mockResolvedValue({
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
        profilePicUrl: null,
        createdAt: new Date('2026-12-17T10:00:00.000Z'),
        updatedAt: new Date('2026-12-18T11:00:00.000Z'),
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

  it('fetches a single user by id', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';

    await controller.getUserById(userId);

    expect(adminUsers.getUserById).toHaveBeenCalledWith(userId);
  });

  it('lists organization memberships for a user', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const query = Object.assign(new ListAdminUserOrganizationsQueryDto(), {
      limit: 10,
      cursor: 'cursor-1',
    });

    await controller.getUserOrganizations(userId, query);

    expect(adminUsers.getUserOrganizations).toHaveBeenCalledWith(userId, query);
  });

  it('suspends a user with the authenticated actor id', async () => {
    const actorId = '99999999-9999-4999-8999-999999999999';
    const userId = '11111111-1111-4111-8111-111111111111';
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

    await controller.suspendUser(auth, userId);

    expect(adminUsers.suspendUser).toHaveBeenCalledWith(actorId, userId);
  });

  it('reactivates a user with the authenticated actor id', async () => {
    const actorId = '99999999-9999-4999-8999-999999999999';
    const userId = '11111111-1111-4111-8111-111111111111';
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

    await controller.reactivateUser(auth, userId);

    expect(adminUsers.reactivateUser).toHaveBeenCalledWith(actorId, userId);
  });
});
