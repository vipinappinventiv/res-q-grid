import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { ListOrganizationMembersQueryDto } from './dto/list-organization-members-query.dto';
import { UpdateOrganizationMemberRoleDto } from './dto/update-organization-member-role.dto';
import type { OrganizationMembersService } from './members/organization-members.service';
import { OrganizationMembersController } from './organization-members.controller';

describe('OrganizationMembersController', () => {
  const auth: AuthenticatedSessionContext = {
    userId: 'user-42',
    sessionId: 'session-1',
    user: {
      id: 'user-42',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };

  let members: {
    listMembers: jest.Mock;
    getMemberById: jest.Mock;
    changeMemberRole: jest.Mock;
    removeMember: jest.Mock;
  };
  let controller: OrganizationMembersController;

  beforeEach(() => {
    members = {
      listMembers: jest.fn().mockResolvedValue({
        items: [],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
      }),
      getMemberById: jest.fn().mockResolvedValue({
        membershipId: '33333333-3333-4333-8333-333333333333',
        userId: '11111111-1111-4111-8111-111111111111',
        fullName: 'Ada Lovelace',
        role: 'MEMBER',
        status: 'ACTIVE',
        startedAt: new Date(),
        endedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      changeMemberRole: jest.fn(),
      removeMember: jest.fn(),
    };
    controller = new OrganizationMembersController(
      members as unknown as OrganizationMembersService,
    );
  });

  it('lists members with auth and query', async () => {
    const organizationId = '22222222-2222-4222-8222-222222222222';
    const query = Object.assign(new ListOrganizationMembersQueryDto(), {
      status: 'ACTIVE',
      limit: 10,
    });

    await controller.listMembers(auth, organizationId, query);

    expect(members.listMembers).toHaveBeenCalledWith(
      auth,
      organizationId,
      query,
    );
  });

  it('fetches a member by id with auth', async () => {
    const organizationId = '22222222-2222-4222-8222-222222222222';
    const membershipId = '33333333-3333-4333-8333-333333333333';

    await controller.getMemberById(auth, organizationId, membershipId);

    expect(members.getMemberById).toHaveBeenCalledWith(
      auth,
      organizationId,
      membershipId,
    );
  });

  it('changes a member role with auth and body role', async () => {
    const organizationId = '22222222-2222-4222-8222-222222222222';
    const membershipId = '33333333-3333-4333-8333-333333333333';
    const body = Object.assign(new UpdateOrganizationMemberRoleDto(), {
      role: 'MANAGER',
    });

    await controller.changeMemberRole(auth, organizationId, membershipId, body);

    expect(members.changeMemberRole).toHaveBeenCalledWith(
      auth,
      organizationId,
      membershipId,
      'MANAGER',
    );
  });

  it('removes a member with auth', async () => {
    const organizationId = '22222222-2222-4222-8222-222222222222';
    const membershipId = '33333333-3333-4333-8333-333333333333';

    await controller.removeMember(auth, organizationId, membershipId);

    expect(members.removeMember).toHaveBeenCalledWith(
      auth,
      organizationId,
      membershipId,
    );
  });
});
