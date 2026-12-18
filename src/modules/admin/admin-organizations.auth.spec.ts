import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  SESSION_UNAUTHORIZED_MESSAGE,
  SUPER_ADMIN_FORBIDDEN_MESSAGE,
} from '../../constants/messages.constants';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import { AdminOrganizationsController } from './admin-organizations.controller';
import { AdminOrganizationsService } from './organizations/admin-organizations.service';

describe('AdminOrganizationsController authorization', () => {
  let app: INestApplication;
  let authContext: AuthenticatedSessionContext | undefined;
  const listOrganizations = jest.fn().mockResolvedValue({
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
          throw new UnauthorizedException(SESSION_UNAUTHORIZED_MESSAGE);
        }
        request.auth = authContext;
        return true;
      },
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [AdminOrganizationsController],
      providers: [
        SuperAdminGuard,
        {
          provide: AdminOrganizationsService,
          useValue: { listOrganizations },
        },
      ],
    })
      .overrideGuard(SessionAuthGuard)
      .useValue(sessionAuthStub)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    listOrganizations.mockClear();
    authContext = undefined;
  });

  it('allows SUPER_ADMIN to access GET /admin/organizations', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .get('/admin/organizations')
      .expect(200);

    expect(listOrganizations).toHaveBeenCalled();
  });

  it('rejects unauthenticated access with HTTP 401', async () => {
    const response = await request(app.getHttpServer() as App)
      .get('/admin/organizations')
      .expect(401);

    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
    expect(listOrganizations).not.toHaveBeenCalled();
  });

  it('rejects a normal USER with HTTP 403', async () => {
    authContext = authFor('USER');

    const response = await request(app.getHttpServer() as App)
      .get('/admin/organizations')
      .expect(403);

    expect(response.body).toMatchObject({
      message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
    expect(listOrganizations).not.toHaveBeenCalled();
  });

  it('rejects an invalid organization type query with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .get('/admin/organizations')
      .query({ type: 'NOT_A_TYPE' })
      .expect(400);

    expect(listOrganizations).not.toHaveBeenCalled();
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
