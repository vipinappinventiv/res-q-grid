import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { ResponseInterceptor } from '../../common/response/response.interceptor';
import {
  DONATION_CATALOG_OPTIONS_FETCHED_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
} from '../../constants/messages.constants';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import {
  DonationCatalogService,
  groupCatalogOptions,
} from './catalog/donation-catalog.service';
import { DonationsController } from './donations.controller';

describe('DonationsController HTTP', () => {
  let app: INestApplication;
  let authContext: AuthenticatedSessionContext | undefined;
  const catalog = groupCatalogOptions([
    {
      id: 'unit-id',
      category: 'FOOD',
      fieldKey: 'unit',
      value: 'KG',
      label: 'Kg',
      sortOrder: 1,
      parentOptionId: null,
      quantityPrecision: 3,
      requiresSize: null,
    },
  ]);
  const listActiveOptions = jest.fn();

  beforeAll(async () => {
    const sessionAuthStub: CanActivate = {
      canActivate(context: ExecutionContext): boolean {
        const req = context.switchToHttp().getRequest<{
          auth?: AuthenticatedSessionContext;
        }>();
        if (authContext === undefined) {
          throw new UnauthorizedException(SESSION_UNAUTHORIZED_MESSAGE);
        }
        req.auth = authContext;
        return true;
      },
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [DonationsController],
      providers: [
        { provide: DonationCatalogService, useValue: { listActiveOptions } },
      ],
    })
      .overrideGuard(SessionAuthGuard)
      .useValue(sessionAuthStub)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    authContext = undefined;
    listActiveOptions.mockReset();
    listActiveOptions.mockResolvedValue(catalog);
  });

  it('protects the route with SessionAuthGuard', () => {
    const handler: unknown = Object.getOwnPropertyDescriptor(
      DonationsController.prototype,
      'listCatalogOptions',
    )?.value;
    const guards: unknown = Reflect.getMetadata(GUARDS_METADATA, handler!);
    expect(guards).toEqual([SessionAuthGuard]);
  });

  it('rejects unauthenticated GET /donations/catalog-options with HTTP 401', async () => {
    const response = await request(app.getHttpServer() as App)
      .get('/donations/catalog-options')
      .expect(401);

    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
    expect(listActiveOptions).not.toHaveBeenCalled();
  });

  it('returns the catalog in the success envelope', async () => {
    authContext = authContextFor();

    const response = await request(app.getHttpServer() as App)
      .get('/donations/catalog-options')
      .expect(200);

    expect(response.body).toEqual({
      success: true,
      message: DONATION_CATALOG_OPTIONS_FETCHED_MESSAGE,
      data: catalog,
    });
    expect(listActiveOptions).toHaveBeenCalledTimes(1);
  });

  it('does not accept writes on the catalog route', async () => {
    authContext = authContextFor();

    await request(app.getHttpServer() as App)
      .post('/donations/catalog-options')
      .send({})
      .expect(404);
    expect(listActiveOptions).not.toHaveBeenCalled();
  });
});

function authContextFor(): AuthenticatedSessionContext {
  return {
    userId: 'user-1',
    sessionId: 'session-1',
    user: {
      id: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };
}
