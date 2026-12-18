import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  INestApplication,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
  SUPER_ADMIN_FORBIDDEN_MESSAGE,
  USER_NOT_FOUND_MESSAGE,
} from '../../constants/messages.constants';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './users/admin-users.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';

describe('AdminUsersController authorization', () => {
  let app: INestApplication;
  let authContext: AuthenticatedSessionContext | undefined;
  const listUsers = jest.fn().mockResolvedValue({
    items: [],
    pagination: { limit: 20, hasMore: false, nextCursor: null },
  });
  const getUserById = jest.fn().mockResolvedValue({
    id: USER_ID,
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+14155552671',
    platformRole: 'USER',
    status: 'ACTIVE',
    otpVerifiedAt: null,
    profilePicUrl: null,
    createdAt: new Date('2026-12-17T10:00:00.000Z'),
    updatedAt: new Date('2026-12-17T10:00:00.000Z'),
  });
  const getUserOrganizations = jest.fn().mockResolvedValue({
    items: [],
    pagination: { limit: 20, hasMore: false, nextCursor: null },
  });
  const suspendUser = jest.fn().mockResolvedValue({
    id: USER_ID,
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+14155552671',
    platformRole: 'USER',
    status: 'SUSPENDED',
    otpVerifiedAt: null,
    profilePicUrl: null,
    createdAt: new Date('2026-12-17T10:00:00.000Z'),
    updatedAt: new Date('2026-12-18T10:00:00.000Z'),
  });
  const reactivateUser = jest.fn().mockResolvedValue({
    id: USER_ID,
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+14155552671',
    platformRole: 'USER',
    status: 'ACTIVE',
    otpVerifiedAt: null,
    profilePicUrl: null,
    createdAt: new Date('2026-12-17T10:00:00.000Z'),
    updatedAt: new Date('2026-12-18T11:00:00.000Z'),
  });

  beforeAll(async () => {
    const sessionAuthStub: CanActivate = {
      canActivate(context: ExecutionContext): boolean {
        const request = context.switchToHttp().getRequest<{
          auth?: AuthenticatedSessionContext;
        }>();
        if (authContext === undefined) {
          throw new UnauthorizedException(SESSION_UNAUTHORIZED_MESSAGE);
        }
        request.auth = authContext;
        return true;
      },
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [AdminUsersController],
      providers: [
        SuperAdminGuard,
        {
          provide: AdminUsersService,
          useValue: {
            listUsers,
            getUserById,
            getUserOrganizations,
            suspendUser,
            reactivateUser,
          },
        },
      ],
    })
      .overrideGuard(SessionAuthGuard)
      .useValue(sessionAuthStub)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    listUsers.mockClear();
    getUserById.mockClear();
    getUserOrganizations.mockClear();
    suspendUser.mockClear();
    reactivateUser.mockClear();
    getUserById.mockResolvedValue({
      id: USER_ID,
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: null,
      profilePicUrl: null,
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      updatedAt: new Date('2026-12-17T10:00:00.000Z'),
    });
    getUserOrganizations.mockResolvedValue({
      items: [],
      pagination: { limit: 20, hasMore: false, nextCursor: null },
    });
    suspendUser.mockResolvedValue({
      id: USER_ID,
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'SUSPENDED',
      otpVerifiedAt: null,
      profilePicUrl: null,
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      updatedAt: new Date('2026-12-18T10:00:00.000Z'),
    });
    reactivateUser.mockResolvedValue({
      id: USER_ID,
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: null,
      profilePicUrl: null,
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      updatedAt: new Date('2026-12-18T11:00:00.000Z'),
    });
    authContext = undefined;
  });

  it('allows SUPER_ADMIN to access GET /admin/users', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .get('/admin/users')
      .expect(200);

    expect(listUsers).toHaveBeenCalled();
  });

  it('rejects unauthenticated access to GET /admin/users with HTTP 401', async () => {
    const response = await request(app.getHttpServer() as App)
      .get('/admin/users')
      .expect(401);

    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
    expect(listUsers).not.toHaveBeenCalled();
  });

  it('rejects a normal USER with HTTP 403', async () => {
    authContext = authFor('USER');

    const response = await request(app.getHttpServer() as App)
      .get('/admin/users')
      .expect(403);

    expect(response.body).toMatchObject({
      message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
    expect(listUsers).not.toHaveBeenCalled();
  });

  it('allows SUPER_ADMIN to access GET /admin/users/:userId', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .get(`/admin/users/${USER_ID}`)
      .expect(200);

    expect(getUserById).toHaveBeenCalledWith(USER_ID);
  });

  it('rejects unauthenticated access to GET /admin/users/:userId with HTTP 401', async () => {
    const response = await request(app.getHttpServer() as App)
      .get(`/admin/users/${USER_ID}`)
      .expect(401);

    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
    expect(getUserById).not.toHaveBeenCalled();
  });

  it('rejects a normal USER on GET /admin/users/:userId with HTTP 403', async () => {
    authContext = authFor('USER');

    const response = await request(app.getHttpServer() as App)
      .get(`/admin/users/${USER_ID}`)
      .expect(403);

    expect(response.body).toMatchObject({
      message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
    expect(getUserById).not.toHaveBeenCalled();
  });

  it('rejects an invalid userId UUID with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    const response = await request(app.getHttpServer() as App)
      .get('/admin/users/not-a-uuid')
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
    });
    expect(String((response.body as { message?: unknown }).message)).toMatch(
      /uuid/i,
    );
    expect(getUserById).not.toHaveBeenCalled();
  });

  it('propagates HTTP 404 when the user is missing', async () => {
    authContext = authFor('SUPER_ADMIN');
    getUserById.mockRejectedValueOnce(
      new NotFoundException(USER_NOT_FOUND_MESSAGE),
    );

    const response = await request(app.getHttpServer() as App)
      .get(`/admin/users/${USER_ID}`)
      .expect(404);

    expect(response.body).toMatchObject({
      message: USER_NOT_FOUND_MESSAGE,
      statusCode: 404,
    });
  });

  it('allows SUPER_ADMIN to access GET /admin/users/:userId/organizations', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .get(`/admin/users/${USER_ID}/organizations`)
      .expect(200);

    expect(getUserOrganizations).toHaveBeenCalledWith(USER_ID, {});
  });

  it('rejects unauthenticated access to organizations with HTTP 401', async () => {
    const response = await request(app.getHttpServer() as App)
      .get(`/admin/users/${USER_ID}/organizations`)
      .expect(401);

    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
    expect(getUserOrganizations).not.toHaveBeenCalled();
  });

  it('rejects a normal USER on organizations with HTTP 403', async () => {
    authContext = authFor('USER');

    const response = await request(app.getHttpServer() as App)
      .get(`/admin/users/${USER_ID}/organizations`)
      .expect(403);

    expect(response.body).toMatchObject({
      message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
    expect(getUserOrganizations).not.toHaveBeenCalled();
  });

  it('rejects an invalid organizations userId UUID with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    const response = await request(app.getHttpServer() as App)
      .get('/admin/users/not-a-uuid/organizations')
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
    });
    expect(String((response.body as { message?: unknown }).message)).toMatch(
      /uuid/i,
    );
    expect(getUserOrganizations).not.toHaveBeenCalled();
  });

  it('propagates HTTP 404 when organizations user is missing', async () => {
    authContext = authFor('SUPER_ADMIN');
    getUserOrganizations.mockRejectedValueOnce(
      new NotFoundException(USER_NOT_FOUND_MESSAGE),
    );

    const response = await request(app.getHttpServer() as App)
      .get(`/admin/users/${USER_ID}/organizations`)
      .expect(404);

    expect(response.body).toMatchObject({
      message: USER_NOT_FOUND_MESSAGE,
      statusCode: 404,
    });
  });

  it('allows SUPER_ADMIN to PATCH /admin/users/:userId/suspend', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .patch(`/admin/users/${USER_ID}/suspend`)
      .expect(200);

    expect(suspendUser).toHaveBeenCalledWith('user-1', USER_ID);
  });

  it('rejects unauthenticated suspend with HTTP 401', async () => {
    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/users/${USER_ID}/suspend`)
      .expect(401);

    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
    expect(suspendUser).not.toHaveBeenCalled();
  });

  it('rejects a normal USER on suspend with HTTP 403', async () => {
    authContext = authFor('USER');

    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/users/${USER_ID}/suspend`)
      .expect(403);

    expect(response.body).toMatchObject({
      message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
    expect(suspendUser).not.toHaveBeenCalled();
  });

  it('rejects an invalid suspend userId UUID with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    const response = await request(app.getHttpServer() as App)
      .patch('/admin/users/not-a-uuid/suspend')
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
    });
    expect(String((response.body as { message?: unknown }).message)).toMatch(
      /uuid/i,
    );
    expect(suspendUser).not.toHaveBeenCalled();
  });

  it('propagates HTTP 404 when suspend target is missing', async () => {
    authContext = authFor('SUPER_ADMIN');
    suspendUser.mockRejectedValueOnce(
      new NotFoundException(USER_NOT_FOUND_MESSAGE),
    );

    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/users/${USER_ID}/suspend`)
      .expect(404);

    expect(response.body).toMatchObject({
      message: USER_NOT_FOUND_MESSAGE,
      statusCode: 404,
    });
  });

  it('propagates HTTP 403 when self-suspension is rejected', async () => {
    authContext = authFor('SUPER_ADMIN');
    suspendUser.mockRejectedValueOnce(
      new ForbiddenException(ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE),
    );

    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/users/${USER_ID}/suspend`)
      .expect(403);

    expect(response.body).toMatchObject({
      message: ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
  });

  it('allows SUPER_ADMIN to PATCH /admin/users/:userId/reactivate', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .patch(`/admin/users/${USER_ID}/reactivate`)
      .expect(200);

    expect(reactivateUser).toHaveBeenCalledWith('user-1', USER_ID);
  });

  it('rejects unauthenticated reactivate with HTTP 401', async () => {
    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/users/${USER_ID}/reactivate`)
      .expect(401);

    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
    expect(reactivateUser).not.toHaveBeenCalled();
  });

  it('rejects a normal USER on reactivate with HTTP 403', async () => {
    authContext = authFor('USER');

    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/users/${USER_ID}/reactivate`)
      .expect(403);

    expect(response.body).toMatchObject({
      message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
    expect(reactivateUser).not.toHaveBeenCalled();
  });

  it('rejects an invalid reactivate userId UUID with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    const response = await request(app.getHttpServer() as App)
      .patch('/admin/users/not-a-uuid/reactivate')
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
    });
    expect(String((response.body as { message?: unknown }).message)).toMatch(
      /uuid/i,
    );
    expect(reactivateUser).not.toHaveBeenCalled();
  });

  it('propagates HTTP 404 when reactivate target is missing', async () => {
    authContext = authFor('SUPER_ADMIN');
    reactivateUser.mockRejectedValueOnce(
      new NotFoundException(USER_NOT_FOUND_MESSAGE),
    );

    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/users/${USER_ID}/reactivate`)
      .expect(404);

    expect(response.body).toMatchObject({
      message: USER_NOT_FOUND_MESSAGE,
      statusCode: 404,
    });
  });
});

function authFor(
  platformRole: 'USER' | 'SUPER_ADMIN',
): AuthenticatedSessionContext {
  return {
    userId: 'user-1',
    sessionId: 'session-1',
    user: {
      id: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole,
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };
}
