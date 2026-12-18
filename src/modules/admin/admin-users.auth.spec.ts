import {
  CanActivate,
  ExecutionContext,
  INestApplication,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { SUPER_ADMIN_FORBIDDEN_MESSAGE } from '../../constants/messages.constants';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './users/admin-users.service';

describe('AdminUsersController authorization', () => {
  let app: INestApplication;
  let authContext: AuthenticatedSessionContext | undefined;
  const listUsers = jest.fn().mockResolvedValue({
    items: [],
    pagination: { limit: 20, hasMore: false, nextCursor: null },
  });

  beforeAll(async () => {
    const sessionAuthStub: CanActivate = {
      canActivate(context: ExecutionContext): boolean {
        const request = context.switchToHttp().getRequest<{
          auth?: AuthenticatedSessionContext;
        }>();
        if (authContext === undefined) {
          return false;
        }
        request.auth = authContext;
        return true;
      },
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [AdminUsersController],
      providers: [
        SuperAdminGuard,
        { provide: AdminUsersService, useValue: { listUsers } },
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
    authContext = undefined;
  });

  it('allows SUPER_ADMIN to access GET /admin/users', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .get('/admin/users')
      .expect(200);

    expect(listUsers).toHaveBeenCalled();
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
