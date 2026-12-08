import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { configureApp } from './../src/bootstrap/configure-app';
import { AppModule } from './../src/app.module';
import { API_PREFIX, LIVENESS_ROUTE } from './../src/constants/api.constants';
import { APP_NAME } from './../src/constants/app.constants';
import { REQUEST_ID_HEADER } from './../src/constants/http.constants';
import {
  API_RUNNING_MESSAGE,
  PROCESS_LIVE_MESSAGE,
} from './../src/constants/messages.constants';

const GENERATED_REQUEST_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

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

  it(`GET /${LIVENESS_ROUTE} reports the process without the API prefix`, () => {
    return request(app.getHttpServer())
      .get(`/${LIVENESS_ROUTE}`)
      .expect(200)
      .expect(REQUEST_ID_HEADER, GENERATED_REQUEST_ID)
      .expect({
        success: true,
        message: PROCESS_LIVE_MESSAGE,
        data: { status: 'ok' },
      });
  });

  it(`GET /${API_PREFIX}/${LIVENESS_ROUTE} is not the liveness route`, () => {
    return request(app.getHttpServer())
      .get(`/${API_PREFIX}/${LIVENESS_ROUTE}`)
      .expect(404)
      .expect({
        success: false,
        message: `Cannot GET /${API_PREFIX}/${LIVENESS_ROUTE}`,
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
