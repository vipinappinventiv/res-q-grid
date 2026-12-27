import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ORGANIZATION_ID_HEADER_INVALID_MESSAGE,
  ORGANIZATION_ID_HEADER_REQUIRED_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
} from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import type { AuthenticatedSessionContext } from '../../auth/session-auth.types';
import {
  OrganizationAccessService,
  type OrganizationMemberContext,
} from './organization-access.service';
import {
  OrganizationContextGuard,
  requireOrganizationContext,
} from './organization-context.guard';

const USER_ID = '4e000000-0000-4000-8000-000000000001';
const ORGANIZATION_ID = '4e000000-0000-4000-8000-000000000002';

const auth: AuthenticatedSessionContext = {
  userId: USER_ID,
  sessionId: '4e000000-0000-4000-8000-000000000003',
  user: {
    id: USER_ID,
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+14155552671',
    platformRole: 'USER',
    status: 'ACTIVE',
    otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
  },
};

const memberContext: OrganizationMemberContext = {
  organization: {
    id: ORGANIZATION_ID,
    name: 'ABC Restaurant',
    type: 'RESTAURANT',
    capability: 'DONATE',
    status: 'ACTIVE',
    approvedAt: null,
  },
  membership: {
    id: '4e000000-0000-4000-8000-000000000004',
    userId: USER_ID,
    organizationId: ORGANIZATION_ID,
    role: 'OPERATOR',
  },
};

interface TestRequest {
  headers: Record<string, string | string[] | undefined>;
  auth?: AuthenticatedSessionContext;
  organizationContext?: OrganizationMemberContext;
}

describe('OrganizationContextGuard', () => {
  const db = { select: jest.fn() };
  let requireActiveMember: jest.Mock;
  let guard: OrganizationContextGuard;

  beforeEach(async () => {
    requireActiveMember = jest.fn().mockResolvedValue(memberContext);
    const moduleRef = await Test.createTestingModule({
      providers: [
        OrganizationContextGuard,
        { provide: DatabaseService, useValue: { db } },
        {
          provide: OrganizationAccessService,
          useValue: { requireActiveMember },
        },
      ],
    }).compile();
    guard = moduleRef.get(OrganizationContextGuard);
  });

  function requestWith(
    headers: TestRequest['headers'],
    withAuth = true,
  ): TestRequest {
    return withAuth ? { headers, auth } : { headers };
  }

  function contextFor(request: TestRequest): ExecutionContext {
    return {
      switchToHttp: () => ({ getRequest: () => request }),
    } as ExecutionContext;
  }

  it.each([
    ['missing', {}],
    ['empty', { 'x-organization-id': '' }],
  ])(
    'rejects with 400 when the X-Organization-Id header is %s',
    async (_case, headers) => {
      const request = requestWith(headers);

      await expect(guard.canActivate(contextFor(request))).rejects.toThrow(
        new BadRequestException(ORGANIZATION_ID_HEADER_REQUIRED_MESSAGE),
      );
      expect(requireActiveMember).not.toHaveBeenCalled();
      expect(request.organizationContext).toBeUndefined();
    },
  );

  it.each([
    ['not a UUID', 'not-a-uuid'],
    ['truncated', '4e000000-0000-4000-8000-00000000000'],
    ['two values', `${ORGANIZATION_ID}, ${ORGANIZATION_ID}`],
    ['an array', [ORGANIZATION_ID, ORGANIZATION_ID]],
  ])(
    'rejects an X-Organization-Id header that is %s with 400',
    async (_case, value) => {
      const request = requestWith({ 'x-organization-id': value });

      await expect(guard.canActivate(contextFor(request))).rejects.toThrow(
        new BadRequestException(ORGANIZATION_ID_HEADER_INVALID_MESSAGE),
      );
      expect(requireActiveMember).not.toHaveBeenCalled();
    },
  );

  it('rejects a request without session auth with 401 before reading the header', async () => {
    const request = requestWith({}, false);

    await expect(guard.canActivate(contextFor(request))).rejects.toThrow(
      new UnauthorizedException(SESSION_UNAUTHORIZED_MESSAGE),
    );
    expect(requireActiveMember).not.toHaveBeenCalled();
  });

  it('resolves the active membership and attaches it to the request', async () => {
    const request = requestWith({ 'x-organization-id': ORGANIZATION_ID });

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);

    expect(requireActiveMember).toHaveBeenCalledWith(
      db,
      USER_ID,
      ORGANIZATION_ID,
    );
    expect(request.organizationContext).toBe(memberContext);
    expect(requireOrganizationContext(request)).toBe(memberContext);
  });

  it('propagates the opaque 404 for a missing organization or non-member', async () => {
    requireActiveMember.mockRejectedValue(
      new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE),
    );
    const request = requestWith({ 'x-organization-id': ORGANIZATION_ID });

    await expect(guard.canActivate(contextFor(request))).rejects.toThrow(
      new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE),
    );
    expect(request.organizationContext).toBeUndefined();
  });
});

describe('requireOrganizationContext', () => {
  it('fails loudly when OrganizationContextGuard did not run', () => {
    expect(() => requireOrganizationContext({})).toThrow(
      'OrganizationContextGuard must run before @CurrentOrganization().',
    );
  });
});
