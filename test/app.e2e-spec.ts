import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { configureApp } from './../src/bootstrap/configure-app';
import { AppModule } from './../src/app.module';
import { API_PREFIX, HEALTH_ROUTE } from './../src/constants/api.constants';
import { APP_NAME } from './../src/constants/app.constants';
import { REQUEST_ID_HEADER } from './../src/constants/http.constants';
import {
  API_RUNNING_MESSAGE,
  HEALTH_CHECK_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
} from './../src/constants/messages.constants';
import { HealthService } from './../src/modules/health/health.service';
import type { HealthReport } from './../src/modules/health/health.types';

const GENERATED_REQUEST_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const healthyReport: HealthReport = {
  status: 'ok',
  ready: true,
  checks: {
    application: { status: 'up' },
    database: { status: 'up' },
    redis: { status: 'up' },
  },
};

const unreadyReport: HealthReport = {
  status: 'degraded',
  ready: false,
  checks: {
    application: { status: 'up' },
    database: { status: 'down' },
    redis: { status: 'up' },
  },
};

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({
        check: jest.fn().mockResolvedValue(healthyReport),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  it(`/${API_PREFIX} (GET)`, () => {
    return request(app.getHttpServer())
      .get(`/${API_PREFIX}`)
      .expect(200)
      .expect({
        success: true,
        message: API_RUNNING_MESSAGE,
        data: {
          name: APP_NAME,
        },
      });
  });

  it(`GET /${HEALTH_ROUTE} reports health outside the API prefix`, () => {
    return request(app.getHttpServer())
      .get(`/${HEALTH_ROUTE}`)
      .expect(200)
      .expect(REQUEST_ID_HEADER, GENERATED_REQUEST_ID)
      .expect({
        success: true,
        message: HEALTH_CHECK_MESSAGE,
        data: healthyReport,
      });
  });

  it(`GET /${API_PREFIX}/${HEALTH_ROUTE} is not the health route`, () => {
    return request(app.getHttpServer())
      .get(`/${API_PREFIX}/${HEALTH_ROUTE}`)
      .expect(404)
      .expect({
        success: false,
        message: `Cannot GET /${API_PREFIX}/${HEALTH_ROUTE}`,
        errors: [],
      });
  });

  it('GET /health/live is removed', () => {
    return request(app.getHttpServer()).get('/health/live').expect(404).expect({
      success: false,
      message: 'Cannot GET /health/live',
      errors: [],
    });
  });

  it('/ (GET) is not an API route', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(404)
      .expect(REQUEST_ID_HEADER, GENERATED_REQUEST_ID)
      .expect({
        success: false,
        message: 'Cannot GET /',
        errors: [],
      });
  });

  it('returns a generated request id', () => {
    return request(app.getHttpServer())
      .get(`/${API_PREFIX}`)
      .expect(200)
      .expect(REQUEST_ID_HEADER, GENERATED_REQUEST_ID);
  });

  it('keeps a safe incoming request id', () => {
    return request(app.getHttpServer())
      .get(`/${API_PREFIX}`)
      .set(REQUEST_ID_HEADER, 'pickup-42')
      .expect(200)
      .expect(REQUEST_ID_HEADER, 'pickup-42');
  });

  it('replaces an unsafe request id', () => {
    return request(app.getHttpServer())
      .get(`/${API_PREFIX}`)
      .set(REQUEST_ID_HEADER, 'bad id')
      .expect(200)
      .expect(REQUEST_ID_HEADER, GENERATED_REQUEST_ID);
  });

  it('sets baseline security headers', () => {
    return request(app.getHttpServer())
      .get(`/${API_PREFIX}`)
      .expect(200)
      .expect('x-content-type-options', 'nosniff')
      .expect('x-frame-options', 'SAMEORIGIN')
      .expect((response) => {
        if (response.headers['x-powered-by'] !== undefined) {
          throw new Error('X-Powered-By should not be exposed');
        }
      });
  });

  afterEach(async () => {
    await app.close();
  });
});

describe('GET /health when unready (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({
        check: jest.fn().mockResolvedValue(unreadyReport),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns HTTP 503 with the health report in data', () => {
    return request(app.getHttpServer())
      .get(`/${HEALTH_ROUTE}`)
      .expect(503)
      .expect({
        success: false,
        message: SERVICE_UNAVAILABLE_MESSAGE,
        errors: [],
        data: unreadyReport,
      });
  });
});
