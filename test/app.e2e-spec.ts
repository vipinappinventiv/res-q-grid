import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { configureApp } from './../src/configure-app';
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

  it('/ (GET)', () => {
    return request(app.getHttpServer()).get('/').expect(200).expect({
      name: 'ResQGrid',
      message: 'API is running',
    });
  });

  it('sets baseline security headers', () => {
    return request(app.getHttpServer())
      .get('/')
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
