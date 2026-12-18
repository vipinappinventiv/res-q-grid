import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { ListJoinRequestsQueryDto } from './dto/list-join-requests-query.dto';
import type { OrganizationJoinRequestsService } from './join-requests/organization-join-requests.service';
import { MyOrganizationJoinRequestsController } from './my-organization-join-requests.controller';

describe('MyOrganizationJoinRequestsController', () => {
  it('lists the authenticated user join requests', async () => {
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
    const joinRequests = {
      listMine: jest.fn().mockResolvedValue({
        items: [],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
      }),
    };
    const controller = new MyOrganizationJoinRequestsController(
      joinRequests as unknown as OrganizationJoinRequestsService,
    );
    const query = Object.assign(new ListJoinRequestsQueryDto(), {
      status: 'PENDING',
      limit: 5,
    });

    await controller.listMine(auth, query);

    expect(joinRequests.listMine).toHaveBeenCalledWith(auth, query);
  });
});
