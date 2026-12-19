import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap/configure-app';
import type { AppConfig, NodeEnv } from './../src/config/env.validation';
import {
  API_PREFIX,
  DOCS_PATH,
  HEALTH_ROUTE,
} from './../src/constants/api.constants';
import {
  ADMIN_USER_ORGANIZATIONS_SUMMARY,
  ADMIN_ORGANIZATIONS_APPROVE_SUMMARY,
  ADMIN_ORGANIZATIONS_DETAIL_SUMMARY,
  ADMIN_ORGANIZATIONS_LIST_SUMMARY,
  ADMIN_ORGANIZATIONS_REJECT_SUMMARY,
  ADMIN_ORGANIZATIONS_STATUS_SUMMARY,
  ADMIN_AUDIT_LOGS_LIST_SUMMARY,
  ADMIN_USER_REACTIVATE_SUMMARY,
  ADMIN_USER_SUSPEND_SUMMARY,
  ADMIN_USERS_DETAIL_SUMMARY,
  ADMIN_USERS_LIST_SUMMARY,
  API_RUNNING_SUMMARY,
  CHECK_AVAILABILITY_SUMMARY,
  HEALTH_CHECK_SUMMARY,
  LOGIN_SUMMARY,
  LOGOUT_SUMMARY,
  CREATE_ORGANIZATION_LOCATION_SUMMARY,
  ORGANIZATION_LOCATION_DELETE_SUMMARY,
  ORGANIZATION_LOCATION_DETAIL_SUMMARY,
  ORGANIZATION_LOCATION_UPDATE_SUMMARY,
  ORGANIZATION_LOCATIONS_LIST_SUMMARY,
  CREATE_ORGANIZATION_SUMMARY,
  FORGOT_PASSWORD_SUMMARY,
  JOIN_REQUEST_CANCEL_SUMMARY,
  JOIN_REQUEST_DECIDE_SUMMARY,
  JOIN_REQUEST_SUBMIT_SUMMARY,
  JOIN_REQUESTS_LIST_INCOMING_SUMMARY,
  JOIN_REQUESTS_LIST_MINE_SUMMARY,
  ORGANIZATION_DETAIL_SUMMARY,
  ORGANIZATION_LEAVE_SUMMARY,
  ORGANIZATION_MEMBER_DETAIL_SUMMARY,
  ORGANIZATION_MEMBER_REMOVE_SUMMARY,
  ORGANIZATION_MEMBER_ROLE_UPDATE_SUMMARY,
  ORGANIZATION_MEMBERS_LIST_SUMMARY,
  ORGANIZATION_TYPES_SUMMARY,
  PROFILE_SUMMARY,
  REGISTER_SUMMARY,
  RESEND_OTP_SUMMARY,
  RESET_PASSWORD_SUMMARY,
  SEARCH_ORGANIZATIONS_SUMMARY,
  VERIFY_OTP_SUMMARY,
  VERIFY_PASSWORD_RESET_OTP_SUMMARY,
} from './../src/constants/messages.constants';
import { SESSION_TTL_SECONDS_DEFAULT } from './../src/constants/session.constants';

describe('OpenAPI (e2e)', () => {
  it('serves the UI and the spec outside production', async () => {
    const app = await createApp('development');

    try {
      const spec = await request(app.getHttpServer())
        .get(`/${DOCS_PATH}-json`)
        .expect(200)
        .expect('content-type', /json/);

      expect(operationSummary(spec.text, `/${API_PREFIX}`, 'get')).toBe(
        API_RUNNING_SUMMARY,
      );
      expect(operationSummary(spec.text, `/${HEALTH_ROUTE}`, 'get')).toBe(
        HEALTH_CHECK_SUMMARY,
      );
      expect(
        operationSummary(spec.text, `/${API_PREFIX}/auth/register`, 'post'),
      ).toBe(REGISTER_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/auth/check-availability`,
          'get',
        ),
      ).toBe(CHECK_AVAILABILITY_SUMMARY);
      expect(
        operationSummary(spec.text, `/${API_PREFIX}/auth/resend-otp`, 'post'),
      ).toBe(RESEND_OTP_SUMMARY);
      expect(
        operationSummary(spec.text, `/${API_PREFIX}/auth/verify-otp`, 'post'),
      ).toBe(VERIFY_OTP_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/auth/forgot-password`,
          'post',
        ),
      ).toBe(FORGOT_PASSWORD_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/auth/verify-password-reset-otp`,
          'post',
        ),
      ).toBe(VERIFY_PASSWORD_RESET_OTP_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/auth/reset-password`,
          'post',
        ),
      ).toBe(RESET_PASSWORD_SUMMARY);
      expect(
        operationSummary(spec.text, `/${API_PREFIX}/auth/login`, 'post'),
      ).toBe(LOGIN_SUMMARY);
      expect(
        operationSummary(spec.text, `/${API_PREFIX}/auth/logout`, 'post'),
      ).toBe(LOGOUT_SUMMARY);
      expect(
        operationSummary(spec.text, `/${API_PREFIX}/auth/profile`, 'get'),
      ).toBe(PROFILE_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/types`,
          'get',
        ),
      ).toBe(ORGANIZATION_TYPES_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/search`,
          'get',
        ),
      ).toBe(SEARCH_ORGANIZATIONS_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}`,
          'get',
        ),
      ).toBe(ORGANIZATION_DETAIL_SUMMARY);
      expect(
        operationSummary(spec.text, `/${API_PREFIX}/organizations`, 'post'),
      ).toBe(CREATE_ORGANIZATION_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/locations`,
          'post',
        ),
      ).toBe(CREATE_ORGANIZATION_LOCATION_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/locations`,
          'get',
        ),
      ).toBe(ORGANIZATION_LOCATIONS_LIST_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/locations/{locationId}`,
          'get',
        ),
      ).toBe(ORGANIZATION_LOCATION_DETAIL_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/locations/{locationId}`,
          'patch',
        ),
      ).toBe(ORGANIZATION_LOCATION_UPDATE_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/locations/{locationId}`,
          'delete',
        ),
      ).toBe(ORGANIZATION_LOCATION_DELETE_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/members`,
          'get',
        ),
      ).toBe(ORGANIZATION_MEMBERS_LIST_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/members/{membershipId}`,
          'get',
        ),
      ).toBe(ORGANIZATION_MEMBER_DETAIL_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/leave`,
          'post',
        ),
      ).toBe(ORGANIZATION_LEAVE_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/members/{membershipId}`,
          'delete',
        ),
      ).toBe(ORGANIZATION_MEMBER_REMOVE_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/members/{membershipId}/role`,
          'patch',
        ),
      ).toBe(ORGANIZATION_MEMBER_ROLE_UPDATE_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/join-requests`,
          'post',
        ),
      ).toBe(JOIN_REQUEST_SUBMIT_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/join-requests`,
          'get',
        ),
      ).toBe(JOIN_REQUESTS_LIST_INCOMING_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/join-requests/{requestId}/decide`,
          'post',
        ),
      ).toBe(JOIN_REQUEST_DECIDE_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/organizations/{organizationId}/join-requests/{requestId}/cancel`,
          'post',
        ),
      ).toBe(JOIN_REQUEST_CANCEL_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/auth/organization-join-requests`,
          'get',
        ),
      ).toBe(JOIN_REQUESTS_LIST_MINE_SUMMARY);
      expect(
        operationSummary(spec.text, `/${API_PREFIX}/admin/users`, 'get'),
      ).toBe(ADMIN_USERS_LIST_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/admin/users/{userId}`,
          'get',
        ),
      ).toBe(ADMIN_USERS_DETAIL_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/admin/users/{userId}/organizations`,
          'get',
        ),
      ).toBe(ADMIN_USER_ORGANIZATIONS_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/admin/users/{userId}/suspend`,
          'patch',
        ),
      ).toBe(ADMIN_USER_SUSPEND_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/admin/users/{userId}/reactivate`,
          'patch',
        ),
      ).toBe(ADMIN_USER_REACTIVATE_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/admin/organizations`,
          'get',
        ),
      ).toBe(ADMIN_ORGANIZATIONS_LIST_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/admin/organizations/{organizationId}`,
          'get',
        ),
      ).toBe(ADMIN_ORGANIZATIONS_DETAIL_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/admin/organizations/{organizationId}/approve`,
          'patch',
        ),
      ).toBe(ADMIN_ORGANIZATIONS_APPROVE_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/admin/organizations/{organizationId}/reject`,
          'patch',
        ),
      ).toBe(ADMIN_ORGANIZATIONS_REJECT_SUMMARY);
      expect(
        operationSummary(
          spec.text,
          `/${API_PREFIX}/admin/organizations/{organizationId}/status`,
          'patch',
        ),
      ).toBe(ADMIN_ORGANIZATIONS_STATUS_SUMMARY);
      expect(
        operationSummary(spec.text, `/${API_PREFIX}/admin/audit-logs`, 'get'),
      ).toBe(ADMIN_AUDIT_LOGS_LIST_SUMMARY);

      const openApi = JSON.parse(spec.text) as {
        components?: { securitySchemes?: Record<string, unknown> };
      };
      expect(openApi.components?.securitySchemes?.bearer).toEqual(
        expect.objectContaining({
          type: 'http',
          scheme: 'bearer',
        }),
      );

      await request(app.getHttpServer())
        .get(`/${DOCS_PATH}`)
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
      await request(app.getHttpServer())
        .get(`/${DOCS_PATH}`)
        .expect(404)
        .expect((response) => {
          expect(response.body).toEqual({
            statusCode: 404,
            success: false,
            message: `Cannot GET /${DOCS_PATH}`,
            errors: [],
            path: `/${DOCS_PATH}`,
            timestamp: expect.stringMatching(
              /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
            ) as unknown,
          });
        });
      await request(app.getHttpServer())
        .get(`/${DOCS_PATH}-json`)
        .expect(404)
        .expect((response) => {
          expect(response.body).toEqual({
            statusCode: 404,
            success: false,
            message: `Cannot GET /${DOCS_PATH}-json`,
            errors: [],
            path: `/${DOCS_PATH}-json`,
            timestamp: expect.stringMatching(
              /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
            ) as unknown,
          });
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

        if (key === 'REDIS_URL') {
          return 'redis://localhost:6379';
        }

        if (key === 'OTP_HASH_SECRET') {
          return 'test-only-otp-hash-secret-32chars!';
        }

        if (key === 'RATE_LIMIT_HASH_SECRET') {
          return 'test-only-rate-limit-hash-secret!!';
        }

        if (key === 'SEARCH_CURSOR_HMAC_SECRET') {
          return 'test-only-search-cursor-hmac-secret!!';
        }

        if (key === 'RESEND_API_KEY') {
          return 're_test_ci_only_not_a_real_key';
        }

        if (key === 'RESEND_FROM_EMAIL') {
          return 'ResQGrid <onboarding@resend.dev>';
        }

        if (key === 'SESSION_TTL_SECONDS') {
          return SESSION_TTL_SECONDS_DEFAULT;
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

function operationSummary(
  payload: string,
  path: string,
  method: 'get' | 'post',
): string {
  const body: unknown = JSON.parse(payload);

  if (!isRecord(body) || !isRecord(body.paths)) {
    throw new Error('OpenAPI document is missing paths');
  }

  const pathItem = body.paths[path];

  if (!isRecord(pathItem) || !isRecord(pathItem[method])) {
    throw new Error(
      `OpenAPI document is missing ${method.toUpperCase()} ${path}`,
    );
  }

  const operation = pathItem[method];

  if (!isRecord(operation) || typeof operation.summary !== 'string') {
    throw new Error(
      `OpenAPI document is missing summary for ${method.toUpperCase()} ${path}`,
    );
  }

  return operation.summary;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
