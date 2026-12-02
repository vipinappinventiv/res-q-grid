import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { configureApp } from './../src/bootstrap/configure-app';
import { AppModule } from './../src/app.module';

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

  it('/api/v1 (GET)', () => {
    return request(app.getHttpServer())
      .get('/api/v1')
      .expect(200)
      .expect({
        success: true,
        message: 'API is running',
        data: {
          name: 'ResQGrid',
        },
      });
  });

  it('/ (GET) is not an API route', () => {
    return request(app.getHttpServer()).get('/').expect(404).expect({
      success: false,
      message: 'Cannot GET /',
      errors: [],
    });
  });

  it('sets baseline security headers', () => {
    return request(app.getHttpServer())
      .get('/api/v1')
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
