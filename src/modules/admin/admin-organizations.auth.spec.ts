import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  NotFoundException,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  ORGANIZATION_NOT_FOUND_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
  SUPER_ADMIN_FORBIDDEN_MESSAGE,
} from '../../constants/messages.constants';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import { AdminOrganizationsController } from './admin-organizations.controller';
import { AdminOrganizationsService } from './organizations/admin-organizations.service';

const ORGANIZATION_ID = '22222222-2222-4222-8222-222222222222';

describe('AdminOrganizationsController authorization', () => {
  let app: INestApplication;
  let authContext: AuthenticatedSessionContext | undefined;
  const listOrganizations = jest.fn().mockResolvedValue({
    items: [],
    pagination: { limit: 20, hasMore: false, nextCursor: null },
  });
  const getOrganizationById = jest.fn().mockResolvedValue({
    id: ORGANIZATION_ID,
    name: 'ABC Restaurant',
    type: 'RESTAURANT',
    capability: 'DONATE',
    status: 'PENDING_VERIFICATION',
    registrationNumber: null,
    createdByUserId: '11111111-1111-4111-8111-111111111111',
    approvedAt: null,
    approvedByUserId: null,
    createdAt: new Date('2026-12-17T10:00:00.000Z'),
    updatedAt: new Date('2026-12-17T10:00:00.000Z'),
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
          useValue: { listOrganizations, getOrganizationById },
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
    getOrganizationById.mockClear();
    getOrganizationById.mockResolvedValue({
      id: ORGANIZATION_ID,
      name: 'ABC Restaurant',
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'PENDING_VERIFICATION',
      registrationNumber: null,
      createdByUserId: '11111111-1111-4111-8111-111111111111',
      approvedAt: null,
      approvedByUserId: null,
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      updatedAt: new Date('2026-12-17T10:00:00.000Z'),
    });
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

  it('allows SUPER_ADMIN to access GET /admin/organizations/:organizationId', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .get(`/admin/organizations/${ORGANIZATION_ID}`)
      .expect(200);

    expect(getOrganizationById).toHaveBeenCalledWith(ORGANIZATION_ID);
  });

  it('rejects unauthenticated details access with HTTP 401', async () => {
    const response = await request(app.getHttpServer() as App)
      .get(`/admin/organizations/${ORGANIZATION_ID}`)
      .expect(401);

    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
    expect(getOrganizationById).not.toHaveBeenCalled();
  });

  it('rejects a normal USER on details with HTTP 403', async () => {
    authContext = authFor('USER');

    const response = await request(app.getHttpServer() as App)
      .get(`/admin/organizations/${ORGANIZATION_ID}`)
      .expect(403);

    expect(response.body).toMatchObject({
      message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
    expect(getOrganizationById).not.toHaveBeenCalled();
  });

  it('rejects an invalid organizationId UUID with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    const response = await request(app.getHttpServer() as App)
      .get('/admin/organizations/not-a-uuid')
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
    });
    expect(String((response.body as { message?: unknown }).message)).toMatch(
      /uuid/i,
    );
    expect(getOrganizationById).not.toHaveBeenCalled();
  });

  it('propagates HTTP 404 when the organization is missing', async () => {
    authContext = authFor('SUPER_ADMIN');
    getOrganizationById.mockRejectedValueOnce(
      new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE),
    );

    const response = await request(app.getHttpServer() as App)
      .get(`/admin/organizations/${ORGANIZATION_ID}`)
      .expect(404);

    expect(response.body).toMatchObject({
      message: ORGANIZATION_NOT_FOUND_MESSAGE,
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
