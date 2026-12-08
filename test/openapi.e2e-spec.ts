import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap/configure-app';
import type { AppConfig, NodeEnv } from './../src/config/env.validation';

describe('OpenAPI (e2e)', () => {
  it('serves the UI and the spec outside production', async () => {
    const app = await createApp('development');

    try {
      const spec = await request(app.getHttpServer())
        .get('/docs-json')
        .expect(200)
        .expect('content-type', /json/);

      expect(operationSummary(spec.text, '/api/v1')).toBe(
        'Report that the API is running',
      );
      expect(operationSummary(spec.text, '/health/live')).toBe(
        'Report that this process is up',
      );

      await request(app.getHttpServer())
        .get('/docs')
        .expect(200)
        .expect('content-type', /html/)
        .expect((response) => {
          if (!response.text.includes('swagger-ui')) {
            throw new Error('Swagger UI was not served');
          }
        });
    } finally {
      await app.close();
    }
  });

  it('does not serve docs in production', async () => {
    const app = await createApp('production');

    try {
      await request(app.getHttpServer()).get('/docs').expect(404).expect({
        success: false,
        message: 'Cannot GET /docs',
        errors: [],
      });
      await request(app.getHttpServer()).get('/docs-json').expect(404).expect({
        success: false,
        message: 'Cannot GET /docs-json',
        errors: [],
      });
    } finally {
      await app.close();
    }
  });
});

async function createApp(nodeEnv: NodeEnv): Promise<INestApplication<App>> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(ConfigService)
    .useValue({
      get: (key: keyof AppConfig) => {
        if (key === 'NODE_ENV') {
          return nodeEnv;
        }

        if (key === 'DATABASE_URL') {
          return 'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
        }

        return 3000;
      },
    } satisfies Pick<ConfigService<AppConfig, true>, 'get'>)
    .compile();

  const app = moduleFixture.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

function operationSummary(payload: string, path: string): string {
  const body: unknown = JSON.parse(payload);

  if (!isRecord(body) || !isRecord(body.paths)) {
    throw new Error('OpenAPI document is missing paths');
  }

  const pathItem = body.paths[path];

  if (
    !isRecord(pathItem) ||
    !isRecord(pathItem.get) ||
    typeof pathItem.get.summary !== 'string'
  ) {
    throw new Error(`OpenAPI document is missing GET ${path}`);
  }

  return pathItem.get.summary;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
