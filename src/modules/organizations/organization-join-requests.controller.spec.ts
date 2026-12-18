import type { Response } from 'express';
import {
  JOIN_REQUEST_APPROVED_MESSAGE,
  JOIN_REQUEST_REJECTED_MESSAGE,
} from '../../constants/messages.constants';
import { RESPONSE_MESSAGE_LOCALS_KEY } from '../../common/response/response.interceptor';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { DecideJoinRequestDto } from './dto/decide-join-request.dto';
import { ListJoinRequestsQueryDto } from './dto/list-join-requests-query.dto';
import { SubmitJoinRequestDto } from './dto/submit-join-request.dto';
import type { OrganizationJoinRequestsService } from './join-requests/organization-join-requests.service';
import { OrganizationJoinRequestsController } from './organization-join-requests.controller';

describe('OrganizationJoinRequestsController', () => {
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

  let joinRequests: {
    submit: jest.Mock;
    listIncoming: jest.Mock;
    decide: jest.Mock;
    cancel: jest.Mock;
  };
  let controller: OrganizationJoinRequestsController;

  beforeEach(() => {
    joinRequests = {
      submit: jest.fn().mockResolvedValue({
        request: {
          id: 'req-1',
          organizationId: 'org-1',
          status: 'PENDING',
          message: null,
          createdAt: new Date(),
        },
      }),
      listIncoming: jest.fn().mockResolvedValue({
        items: [],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
      }),
      decide: jest.fn().mockResolvedValue({
        request: {
          id: 'req-1',
          status: 'APPROVED',
          reviewedAt: new Date(),
          reviewNote: null,
        },
        membership: { id: 'mem-1', role: 'MEMBER', status: 'ACTIVE' },
      }),
      cancel: jest.fn().mockResolvedValue({
        request: {
          id: 'req-1',
          organizationId: 'org-1',
          status: 'CANCELLED',
          message: null,
          createdAt: new Date(),
        },
      }),
    };
    controller = new OrganizationJoinRequestsController(
      joinRequests as unknown as OrganizationJoinRequestsService,
    );
  });

  it('submits a join request with the optional message', async () => {
    const body = Object.assign(new SubmitJoinRequestDto(), {
      message: 'Hello',
    });

    await controller.submit(auth, 'org-1', body);

    expect(joinRequests.submit).toHaveBeenCalledWith(auth, 'org-1', 'Hello');
  });

  it('lists incoming requests with query filters', async () => {
    const query = Object.assign(new ListJoinRequestsQueryDto(), {
      status: 'PENDING',
      limit: 10,
      cursor: 'cursor-1',
    });

    await controller.listIncoming(auth, 'org-1', query);

    expect(joinRequests.listIncoming).toHaveBeenCalledWith(
      auth,
      'org-1',
      query,
    );
  });

  it('sets approve and reject response messages', async () => {
    const approveBody = Object.assign(new DecideJoinRequestDto(), {
      decision: 'APPROVE',
      assignedRole: 'MEMBER',
    });
    const approveResponse = { locals: {} } as Response;

    await controller.decide(
      auth,
      'org-1',
      'req-1',
      approveBody,
      approveResponse,
    );
    expect(approveResponse.locals?.[RESPONSE_MESSAGE_LOCALS_KEY]).toBe(
      JOIN_REQUEST_APPROVED_MESSAGE,
    );

    joinRequests.decide.mockResolvedValueOnce({
      request: {
        id: 'req-1',
        status: 'REJECTED',
        reviewedAt: new Date(),
        reviewNote: null,
      },
    });
    const rejectBody = Object.assign(new DecideJoinRequestDto(), {
      decision: 'REJECT',
    });
    const rejectResponse = { locals: {} } as Response;

    await controller.decide(auth, 'org-1', 'req-1', rejectBody, rejectResponse);
    expect(rejectResponse.locals?.[RESPONSE_MESSAGE_LOCALS_KEY]).toBe(
      JOIN_REQUEST_REJECTED_MESSAGE,
    );
  });

  it('cancels a join request', async () => {
    await controller.cancel(auth, 'org-1', 'req-1');
    expect(joinRequests.cancel).toHaveBeenCalledWith(auth, 'org-1', 'req-1');
  });
});
