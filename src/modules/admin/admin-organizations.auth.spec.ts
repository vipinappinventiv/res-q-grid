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

const ORGANIZATION_RESPONSE = {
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
} as const;

const APPROVED_ORGANIZATION_RESPONSE = {
  ...ORGANIZATION_RESPONSE,
  status: 'ACTIVE',
  approvedAt: new Date('2026-12-18T10:00:00.000Z'),
  approvedByUserId: 'user-1',
  updatedAt: new Date('2026-12-18T10:00:00.000Z'),
} as const;

const REJECTED_ORGANIZATION_RESPONSE = {
  ...ORGANIZATION_RESPONSE,
  status: 'REJECTED',
  updatedAt: new Date('2026-12-18T10:00:00.000Z'),
} as const;

describe('AdminOrganizationsController authorization', () => {
  let app: INestApplication;
  let authContext: AuthenticatedSessionContext | undefined;
  const listOrganizations = jest.fn().mockResolvedValue({
    items: [],
    pagination: { limit: 20, hasMore: false, nextCursor: null },
  });
  const getOrganizationById = jest
    .fn()
    .mockResolvedValue({ ...ORGANIZATION_RESPONSE });
  const approveOrganization = jest
    .fn()
    .mockResolvedValue({ ...APPROVED_ORGANIZATION_RESPONSE });
  const rejectOrganization = jest
    .fn()
    .mockResolvedValue({ ...REJECTED_ORGANIZATION_RESPONSE });
  const updateOrganizationStatus = jest.fn().mockResolvedValue({
    ...APPROVED_ORGANIZATION_RESPONSE,
    status: 'SUSPENDED',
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
      controllers: [AdminOrganizationsController],
      providers: [
        SuperAdminGuard,
        {
          provide: AdminOrganizationsService,
          useValue: {
            listOrganizations,
            getOrganizationById,
            approveOrganization,
            rejectOrganization,
            updateOrganizationStatus,
          },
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
    approveOrganization.mockClear();
    rejectOrganization.mockClear();
    updateOrganizationStatus.mockClear();
    getOrganizationById.mockResolvedValue({ ...ORGANIZATION_RESPONSE });
    approveOrganization.mockResolvedValue({
      ...APPROVED_ORGANIZATION_RESPONSE,
    });
    rejectOrganization.mockResolvedValue({
      ...REJECTED_ORGANIZATION_RESPONSE,
    });
    updateOrganizationStatus.mockResolvedValue({
      ...APPROVED_ORGANIZATION_RESPONSE,
      status: 'SUSPENDED',
      updatedAt: new Date('2026-12-18T11:00:00.000Z'),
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

  it('allows SUPER_ADMIN to access PATCH /admin/organizations/:organizationId/approve', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/approve`)
      .expect(200);

    expect(approveOrganization).toHaveBeenCalledWith('user-1', ORGANIZATION_ID);
  });

  it('rejects unauthenticated approve access with HTTP 401', async () => {
    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/approve`)
      .expect(401);

    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
    expect(approveOrganization).not.toHaveBeenCalled();
  });

  it('rejects a normal USER on approve with HTTP 403', async () => {
    authContext = authFor('USER');

    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/approve`)
      .expect(403);

    expect(response.body).toMatchObject({
      message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
    expect(approveOrganization).not.toHaveBeenCalled();
  });

  it('rejects an invalid approve organizationId UUID with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    const response = await request(app.getHttpServer() as App)
      .patch('/admin/organizations/not-a-uuid/approve')
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
    });
    expect(String((response.body as { message?: unknown }).message)).toMatch(
      /uuid/i,
    );
    expect(approveOrganization).not.toHaveBeenCalled();
  });

  it('allows SUPER_ADMIN to access PATCH /admin/organizations/:organizationId/reject', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/reject`)
      .expect(200);

    expect(rejectOrganization).toHaveBeenCalledWith('user-1', ORGANIZATION_ID);
  });

  it('rejects unauthenticated reject access with HTTP 401', async () => {
    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/reject`)
      .expect(401);

    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
    expect(rejectOrganization).not.toHaveBeenCalled();
  });

  it('rejects a normal USER on reject with HTTP 403', async () => {
    authContext = authFor('USER');

    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/reject`)
      .expect(403);

    expect(response.body).toMatchObject({
      message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
    expect(rejectOrganization).not.toHaveBeenCalled();
  });

  it('rejects an invalid reject organizationId UUID with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    const response = await request(app.getHttpServer() as App)
      .patch('/admin/organizations/not-a-uuid/reject')
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
    });
    expect(String((response.body as { message?: unknown }).message)).toMatch(
      /uuid/i,
    );
    expect(rejectOrganization).not.toHaveBeenCalled();
  });

  it('allows SUPER_ADMIN to access PATCH /admin/organizations/:organizationId/status', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/status`)
      .send({ action: 'SUSPEND' })
      .expect(200);

    expect(updateOrganizationStatus).toHaveBeenCalledWith(
      'user-1',
      ORGANIZATION_ID,
      'SUSPEND',
    );
  });

  it('rejects unauthenticated status access with HTTP 401', async () => {
    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/status`)
      .send({ action: 'SUSPEND' })
      .expect(401);

    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
    expect(updateOrganizationStatus).not.toHaveBeenCalled();
  });

  it('rejects a normal USER on status with HTTP 403', async () => {
    authContext = authFor('USER');

    const response = await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/status`)
      .send({ action: 'SUSPEND' })
      .expect(403);

    expect(response.body).toMatchObject({
      message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
      statusCode: 403,
    });
    expect(updateOrganizationStatus).not.toHaveBeenCalled();
  });

  it('rejects missing action with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/status`)
      .send({})
      .expect(400);

    expect(updateOrganizationStatus).not.toHaveBeenCalled();
  });

  it('rejects invalid action with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/status`)
      .send({ action: 'APPROVE' })
      .expect(400);

    expect(updateOrganizationStatus).not.toHaveBeenCalled();
  });

  it('rejects unexpected status request properties with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    await request(app.getHttpServer() as App)
      .patch(`/admin/organizations/${ORGANIZATION_ID}/status`)
      .send({ action: 'SUSPEND', reason: 'not allowed' })
      .expect(400);

    expect(updateOrganizationStatus).not.toHaveBeenCalled();
  });

  it('rejects an invalid status organizationId UUID with HTTP 400', async () => {
    authContext = authFor('SUPER_ADMIN');

    const response = await request(app.getHttpServer() as App)
      .patch('/admin/organizations/not-a-uuid/status')
      .send({ action: 'SUSPEND' })
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
    });
    expect(String((response.body as { message?: unknown }).message)).toMatch(
      /uuid/i,
    );
    expect(updateOrganizationStatus).not.toHaveBeenCalled();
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
