import {
  BadRequestException,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  INestApplication,
  Logger,
  Module,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { configureApp } from './../src/bootstrap/configure-app';
import { AppModule } from './../src/app.module';
import { API_PREFIX, HEALTH_ROUTE } from './../src/constants/api.constants';
import { APP_NAME } from './../src/constants/app.constants';
import { REQUEST_ID_HEADER } from './../src/constants/http.constants';
import { hashSessionToken } from './../src/common/session/session-token';
import {
  API_RUNNING_MESSAGE,
  CHECK_AVAILABILITY_SUCCESS_MESSAGE,
  HEALTH_CHECK_MESSAGE,
  OTP_RESEND_COOLDOWN_MESSAGE,
  REGISTER_CONFLICT_MESSAGE,
  REGISTER_EMAIL_DELIVERY_MESSAGE,
  RESEND_OTP_SUCCESS_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
  VALIDATION_FAILED_MESSAGE,
  LOGIN_INVALID_MESSAGE,
  LOGIN_SUCCESS_MESSAGE,
  LOGOUT_SUCCESS_MESSAGE,
  CREATE_ORGANIZATION_LOCATION_SUCCESS_MESSAGE,
  ORGANIZATION_LOCATION_DELETED_MESSAGE,
  ORGANIZATION_LOCATION_FETCHED_MESSAGE,
  ORGANIZATION_LOCATION_UPDATED_MESSAGE,
  ORGANIZATION_LOCATIONS_FETCHED_MESSAGE,
  CREATE_ORGANIZATION_SUCCESS_MESSAGE,
  FORGOT_PASSWORD_SUCCESS_MESSAGE,
  ORGANIZATION_DETAIL_SUCCESS_MESSAGE,
  ORGANIZATION_LEFT_MESSAGE,
  ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
  ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
  ORGANIZATION_MEMBER_REMOVED_MESSAGE,
  ORGANIZATION_MEMBER_ROLE_UPDATED_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  ORGANIZATION_TYPES_SUCCESS_MESSAGE,
  PROFILE_SUCCESS_MESSAGE,
  RATE_LIMIT_EXCEEDED_MESSAGE,
  RESET_PASSWORD_INVALID_MESSAGE,
  RESET_PASSWORD_SUCCESS_MESSAGE,
  SEARCH_COORDINATES_REQUIRED_MESSAGE,
  SEARCH_LAT_LNG_PAIR_MESSAGE,
  SEARCH_ORGANIZATIONS_SUCCESS_MESSAGE,
  SEARCH_QUERY_OR_COORDINATES_MESSAGE,
  VERIFY_OTP_INVALID_MESSAGE,
  VERIFY_OTP_SUCCESS_MESSAGE,
  VERIFY_PASSWORD_RESET_OTP_INVALID_MESSAGE,
  VERIFY_PASSWORD_RESET_OTP_SUCCESS_MESSAGE,
} from './../src/constants/messages.constants';
import { AVAILABILITY_CHECK_ALREADY_REGISTERED } from './../src/constants/availability-check.constants';
import { DatabaseService } from './../src/database/database.service';
import { AuthModule } from './../src/modules/auth/auth.module';
import { AuthService } from './../src/modules/auth/auth.service';
import {
  CurrentAuth,
  SessionAuthGuard,
} from './../src/modules/auth/session-auth.guard';
import type { AuthenticatedSessionContext } from './../src/modules/auth/session-auth.types';
import { HealthService } from './../src/modules/health/health.service';
import type { HealthReport } from './../src/modules/health/health.types';
import { OrganizationMembersService } from './../src/modules/organizations/members/organization-members.service';
import { OrganizationsService } from './../src/modules/organizations/organizations.service';
import { OrganizationSearchService } from './../src/modules/organizations/search/organization-search.service';
import { RateLimitService } from './../src/common/rate-limit/rate-limit.service';

const GENERATED_REQUEST_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const allowAllRateLimits = {
  consume: jest.fn().mockResolvedValue({ allowed: true }),
};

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
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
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
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 404,
          success: false,
          message: `Cannot GET /${API_PREFIX}/${HEALTH_ROUTE}`,
          errors: [],
          path: `/${API_PREFIX}/${HEALTH_ROUTE}`,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('GET /health/live is removed', () => {
    return request(app.getHttpServer())
      .get('/health/live')
      .expect(404)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 404,
          success: false,
          message: 'Cannot GET /health/live',
          errors: [],
          path: '/health/live',
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('/ (GET) is not an API route', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(404)
      .expect(REQUEST_ID_HEADER, GENERATED_REQUEST_ID)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 404,
          success: false,
          message: 'Cannot GET /',
          errors: [],
          path: '/',
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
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
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 503,
          success: false,
          message: SERVICE_UNAVAILABLE_MESSAGE,
          errors: [],
          path: `/${HEALTH_ROUTE}`,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
          data: unreadyReport,
        });
      });
  });
});

describe('Error response format (e2e)', () => {
  let app: INestApplication<App>;
  let registerMock: jest.Mock;
  let errorSpy: jest.SpiedFunction<typeof Logger.error>;

  const registerPath = `/${API_PREFIX}/auth/register`;
  const validPayload = {
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+14155552671',
    password: 'CorrectHorseBattery!',
  };

  beforeEach(async () => {
    registerMock = jest.fn();
    errorSpy = jest.spyOn(Logger, 'error').mockImplementation(() => undefined);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(AuthService)
      .useValue({ register: registerMock })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    errorSpy.mockRestore();
    await app.close();
  });

  it('returns a single-item errors array for one unknown property', () => {
    return request(app.getHttpServer())
      .post(registerPath)
      .send({ ...validPayload, emails: 'extra' })
      .expect(400)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 400,
          success: false,
          message: VALIDATION_FAILED_MESSAGE,
          errors: ['property emails should not exist'],
          path: registerPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('returns all unknown properties in errors', () => {
    return request(app.getHttpServer())
      .post(registerPath)
      .send({ ...validPayload, emails: 'extra', emailsTwo: 'extra2' })
      .expect(400)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 400,
          success: false,
          message: VALIDATION_FAILED_MESSAGE,
          errors: [
            'property emails should not exist',
            'property emailsTwo should not exist',
          ],
          path: registerPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('returns all validation messages for invalid email and password together', () => {
    return request(app.getHttpServer())
      .post(registerPath)
      .send({ ...validPayload, email: 'bad-email', password: 'short' })
      .expect(400)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 400,
          success: false,
          message: VALIDATION_FAILED_MESSAGE,
          errors: [
            'email must be an email',
            'password must be longer than or equal to 8 characters',
          ],
          path: registerPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('returns 409 Conflict with empty errors array', () => {
    registerMock.mockRejectedValueOnce(
      new ConflictException(REGISTER_CONFLICT_MESSAGE),
    );

    return request(app.getHttpServer())
      .post(registerPath)
      .send(validPayload)
      .expect(409)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 409,
          success: false,
          message: REGISTER_CONFLICT_MESSAGE,
          errors: [],
          path: registerPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('returns 503 ServiceUnavailable with empty errors array', () => {
    registerMock.mockRejectedValueOnce(
      new ServiceUnavailableException(REGISTER_EMAIL_DELIVERY_MESSAGE),
    );

    return request(app.getHttpServer())
      .post(registerPath)
      .send(validPayload)
      .expect(503)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 503,
          success: false,
          message: REGISTER_EMAIL_DELIVERY_MESSAGE,
          errors: [],
          path: registerPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });
});

describe('GET /api/v1/auth/check-availability (e2e)', () => {
  let app: INestApplication<App>;
  let checkAvailabilityMock: jest.Mock;

  const path = `/${API_PREFIX}/auth/check-availability`;

  beforeEach(async () => {
    checkAvailabilityMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(AuthService)
      .useValue({ checkAvailability: checkAvailabilityMock })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns available for an unused email', () => {
    checkAvailabilityMock.mockResolvedValueOnce({
      identifier: 'email',
      available: true,
    });

    return request(app.getHttpServer())
      .get(path)
      .query({ email: '  Ada@Example.COM ' })
      .expect(200)
      .expect({
        success: true,
        message: CHECK_AVAILABILITY_SUCCESS_MESSAGE,
        data: { identifier: 'email', available: true },
      })
      .expect(() => {
        expect(checkAvailabilityMock).toHaveBeenCalledWith(
          expect.objectContaining({ email: 'ada@example.com' }),
        );
      });
  });

  it('returns unavailable for a registered phone', () => {
    checkAvailabilityMock.mockResolvedValueOnce({
      identifier: 'phone',
      available: false,
      reason: AVAILABILITY_CHECK_ALREADY_REGISTERED,
    });

    return request(app.getHttpServer())
      .get(path)
      .query({ phone: '+14155552671' })
      .expect(200)
      .expect({
        success: true,
        message: CHECK_AVAILABILITY_SUCCESS_MESSAGE,
        data: {
          identifier: 'phone',
          available: false,
          reason: AVAILABILITY_CHECK_ALREADY_REGISTERED,
        },
      });
  });

  it('rejects when both identifiers are provided', () => {
    return request(app.getHttpServer())
      .get(path)
      .query({ email: 'ada@example.com', phone: '+14155552671' })
      .expect(400)
      .expect((response: { body: { success: boolean; message: string } }) => {
        expect(response.body.success).toBe(false);
        expect(response.body.message).toBe(VALIDATION_FAILED_MESSAGE);
        expect(checkAvailabilityMock).not.toHaveBeenCalled();
      });
  });

  it('rejects when neither identifier is provided', () => {
    return request(app.getHttpServer())
      .get(path)
      .expect(400)
      .expect((response: { body: { success: boolean; message: string } }) => {
        expect(response.body.success).toBe(false);
        expect(response.body.message).toBe(VALIDATION_FAILED_MESSAGE);
      });
  });
});

describe('POST /api/v1/auth/resend-otp (e2e)', () => {
  let app: INestApplication<App>;
  let resendMock: jest.Mock;

  const resendPath = `/${API_PREFIX}/auth/resend-otp`;

  beforeEach(async () => {
    resendMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(AuthService)
      .useValue({ resendOtp: resendMock })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns the generic success envelope for registration', () => {
    resendMock.mockResolvedValueOnce({ email: 'ada@example.com' });

    return request(app.getHttpServer())
      .post(resendPath)
      .send({ email: 'ada@example.com', purpose: 'REGISTRATION' })
      .expect(200)
      .expect({
        success: true,
        message: RESEND_OTP_SUCCESS_MESSAGE,
        data: { email: 'ada@example.com' },
      });
  });

  it('returns the generic success envelope for password reset', () => {
    resendMock.mockResolvedValueOnce({ email: 'ada@example.com' });

    return request(app.getHttpServer())
      .post(resendPath)
      .send({ email: 'ada@example.com', purpose: 'PASSWORD_RESET' })
      .expect(200)
      .expect({
        success: true,
        message: RESEND_OTP_SUCCESS_MESSAGE,
        data: { email: 'ada@example.com' },
      })
      .expect(() => {
        expect(resendMock).toHaveBeenCalledWith({
          email: 'ada@example.com',
          purpose: 'PASSWORD_RESET',
        });
      });
  });

  it('returns 429 when the purpose-specific cooldown is active', () => {
    resendMock.mockRejectedValueOnce(
      new HttpException(
        OTP_RESEND_COOLDOWN_MESSAGE,
        HttpStatus.TOO_MANY_REQUESTS,
      ),
    );

    return request(app.getHttpServer())
      .post(resendPath)
      .send({ email: 'ada@example.com', purpose: 'REGISTRATION' })
      .expect(429)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 429,
          success: false,
          message: OTP_RESEND_COOLDOWN_MESSAGE,
          errors: [],
          path: resendPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });
});

describe('POST /api/v1/auth/forgot-password (e2e)', () => {
  let app: INestApplication<App>;
  let forgotMock: jest.Mock;

  const forgotPath = `/${API_PREFIX}/auth/forgot-password`;

  beforeEach(async () => {
    forgotMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(AuthService)
      .useValue({ forgotPassword: forgotMock })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns the generic success envelope', () => {
    forgotMock.mockResolvedValueOnce({ email: 'ada@example.com' });

    return request(app.getHttpServer())
      .post(forgotPath)
      .send({ email: 'ada@example.com' })
      .expect(200)
      .expect({
        success: true,
        message: FORGOT_PASSWORD_SUCCESS_MESSAGE,
        data: { email: 'ada@example.com' },
      });
  });
});

describe('POST /api/v1/auth/verify-password-reset-otp (e2e)', () => {
  let app: INestApplication<App>;
  let verifyResetMock: jest.Mock;

  const verifyResetPath = `/${API_PREFIX}/auth/verify-password-reset-otp`;

  beforeEach(async () => {
    verifyResetMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(AuthService)
      .useValue({ verifyPasswordResetOtp: verifyResetMock })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns a reset token without creating a session field', () => {
    verifyResetMock.mockResolvedValueOnce({
      resetToken: 'opaque-password-reset-token',
      expiresAt: new Date('2026-12-12T12:10:00.000Z'),
    });

    return request(app.getHttpServer())
      .post(verifyResetPath)
      .send({ email: 'ada@example.com', otp: '004281' })
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          success: true,
          message: VERIFY_PASSWORD_RESET_OTP_SUCCESS_MESSAGE,
          data: {
            resetToken: 'opaque-password-reset-token',
            expiresAt: '2026-12-12T12:10:00.000Z',
          },
        });
        expect(JSON.stringify(response.body)).not.toContain('sessionToken');
        expect(JSON.stringify(response.body)).not.toContain('passwordHash');
      });
  });

  it('returns 401 for an invalid password-reset OTP', () => {
    verifyResetMock.mockRejectedValueOnce(
      new UnauthorizedException(VERIFY_PASSWORD_RESET_OTP_INVALID_MESSAGE),
    );

    return request(app.getHttpServer())
      .post(verifyResetPath)
      .send({ email: 'ada@example.com', otp: '000000' })
      .expect(401)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(
          VERIFY_PASSWORD_RESET_OTP_INVALID_MESSAGE,
        );
      });
  });
});

describe('POST /api/v1/auth/reset-password (e2e)', () => {
  let app: INestApplication<App>;
  let resetMock: jest.Mock;

  const resetPath = `/${API_PREFIX}/auth/reset-password`;

  beforeEach(async () => {
    resetMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(AuthService)
      .useValue({ resetPassword: resetMock })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns success without creating a login session', () => {
    resetMock.mockResolvedValueOnce(null);

    return request(app.getHttpServer())
      .post(resetPath)
      .send({
        resetToken: 'opaque-password-reset-token',
        newPassword: 'NewCorrectHorseBattery!',
      })
      .expect(200)
      .expect({
        success: true,
        message: RESET_PASSWORD_SUCCESS_MESSAGE,
        data: null,
      })
      .expect(() => {
        expect(resetMock).toHaveBeenCalledWith({
          resetToken: 'opaque-password-reset-token',
          newPassword: 'NewCorrectHorseBattery!',
        });
        const [payload] = resetMock.mock.calls[0] as [
          { resetToken: string; newPassword: string },
        ];
        expect(payload).not.toHaveProperty('userId');
        expect(payload).not.toHaveProperty('email');
      });
  });

  it('rejects unknown request identity fields', () => {
    return request(app.getHttpServer())
      .post(resetPath)
      .send({
        resetToken: 'opaque-password-reset-token',
        newPassword: 'NewCorrectHorseBattery!',
        userId: 'attacker',
        email: 'attacker@example.com',
      })
      .expect(400)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(VALIDATION_FAILED_MESSAGE);
        expect(resetMock).not.toHaveBeenCalled();
      });
  });

  it('returns 401 for an invalid reset token', () => {
    resetMock.mockRejectedValueOnce(
      new UnauthorizedException(RESET_PASSWORD_INVALID_MESSAGE),
    );

    return request(app.getHttpServer())
      .post(resetPath)
      .send({
        resetToken: 'expired-token',
        newPassword: 'NewCorrectHorseBattery!',
      })
      .expect(401)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(RESET_PASSWORD_INVALID_MESSAGE);
      });
  });
});

describe('POST /api/v1/auth/verify-otp (e2e)', () => {
  let app: INestApplication<App>;
  let verifyMock: jest.Mock;

  const verifyPath = `/${API_PREFIX}/auth/verify-otp`;

  beforeEach(async () => {
    verifyMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(AuthService)
      .useValue({ verifyOtp: verifyMock })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns the session success envelope without sensitive fields', () => {
    verifyMock.mockResolvedValueOnce({
      sessionToken: 'opaque-session-token',
      expiresAt: new Date('2027-01-10T14:18:10.899Z'),
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-12-11T14:18:10.899Z'),
      },
      organizations: [],
      onboarding: {
        status: 'INCOMPLETE',
        nextStep: 'SELECT_PARTICIPATION_TYPE',
      },
    });

    return request(app.getHttpServer())
      .post(verifyPath)
      .send({ email: 'ada@example.com', otp: '004281' })
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          success: true,
          message: VERIFY_OTP_SUCCESS_MESSAGE,
          data: {
            sessionToken: 'opaque-session-token',
            expiresAt: '2027-01-10T14:18:10.899Z',
            user: {
              id: '11111111-1111-4111-8111-111111111111',
              fullName: 'Ada Lovelace',
              email: 'ada@example.com',
              phone: '+14155552671',
              platformRole: 'USER',
              status: 'ACTIVE',
              otpVerifiedAt: '2026-12-11T14:18:10.899Z',
            },
            organizations: [],
            onboarding: {
              status: 'INCOMPLETE',
              nextStep: 'SELECT_PARTICIPATION_TYPE',
            },
          },
        });
        expect(JSON.stringify(response.body)).not.toContain('passwordHash');
        expect(JSON.stringify(response.body)).not.toContain('tokenHash');
      });
  });

  it('returns 401 for invalid OTP', () => {
    verifyMock.mockRejectedValueOnce(
      new UnauthorizedException(VERIFY_OTP_INVALID_MESSAGE),
    );

    return request(app.getHttpServer())
      .post(verifyPath)
      .send({ email: 'ada@example.com', otp: '000000' })
      .expect(401)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 401,
          success: false,
          message: VERIFY_OTP_INVALID_MESSAGE,
          errors: [],
          path: verifyPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('returns 400 when OTP format is invalid', () => {
    return request(app.getHttpServer())
      .post(verifyPath)
      .send({ email: 'ada@example.com', otp: '12ab' })
      .expect(400)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 400,
          success: false,
          message: VALIDATION_FAILED_MESSAGE,
          errors: expect.arrayContaining([
            expect.stringMatching(/otp/i) as unknown,
          ]) as unknown,
          path: verifyPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });
});

describe('POST /api/v1/auth/login (e2e)', () => {
  let app: INestApplication<App>;
  let loginMock: jest.Mock;

  const loginPath = `/${API_PREFIX}/auth/login`;

  beforeEach(async () => {
    loginMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(AuthService)
      .useValue({ login: loginMock })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns the session success envelope without sensitive fields', () => {
    loginMock.mockResolvedValueOnce({
      sessionToken: 'opaque-session-token',
      expiresAt: new Date('2027-01-10T14:18:10.899Z'),
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-12-11T14:18:10.899Z'),
      },
      organizations: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
          hasLocation: true,
        },
      ],
      onboarding: {
        status: 'COMPLETE',
        nextStep: 'HOME',
      },
    });

    return request(app.getHttpServer())
      .post(loginPath)
      .send({
        identifier: 'ada@example.com',
        password: 'CorrectHorseBattery!',
      })
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          success: true,
          message: LOGIN_SUCCESS_MESSAGE,
          data: {
            sessionToken: 'opaque-session-token',
            expiresAt: '2027-01-10T14:18:10.899Z',
            user: {
              id: '11111111-1111-4111-8111-111111111111',
              fullName: 'Ada Lovelace',
              email: 'ada@example.com',
              phone: '+14155552671',
              platformRole: 'USER',
              status: 'ACTIVE',
              otpVerifiedAt: '2026-12-11T14:18:10.899Z',
            },
            organizations: [
              {
                id: '22222222-2222-4222-8222-222222222222',
                name: 'ABC Restaurant',
                type: 'RESTAURANT',
                capability: 'DONATE',
                status: 'ACTIVE',
                membershipRole: 'OWNER',
                hasLocation: true,
              },
            ],
            onboarding: {
              status: 'COMPLETE',
              nextStep: 'HOME',
            },
          },
        });
        expect(JSON.stringify(response.body)).not.toContain('passwordHash');
        expect(JSON.stringify(response.body)).not.toContain('tokenHash');
      });
  });

  it('returns 401 for invalid credentials', () => {
    loginMock.mockRejectedValueOnce(
      new UnauthorizedException(LOGIN_INVALID_MESSAGE),
    );

    return request(app.getHttpServer())
      .post(loginPath)
      .send({
        identifier: 'ada@example.com',
        password: 'WrongPassword1',
      })
      .expect(401)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 401,
          success: false,
          message: LOGIN_INVALID_MESSAGE,
          errors: [],
          path: loginPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('returns 400 when identifier format is invalid', () => {
    return request(app.getHttpServer())
      .post(loginPath)
      .send({
        identifier: 'not-an-email-or-phone',
        password: 'CorrectHorseBattery!',
      })
      .expect(400)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 400,
          success: false,
          message: VALIDATION_FAILED_MESSAGE,
          errors: expect.arrayContaining([
            expect.stringMatching(/identifier/i) as unknown,
          ]) as unknown,
          path: loginPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });
});

@Controller('session-auth-probe')
class SessionAuthProbeController {
  @Get()
  @UseGuards(SessionAuthGuard)
  probe(@CurrentAuth() auth: AuthenticatedSessionContext) {
    return {
      userId: auth.userId,
      sessionId: auth.sessionId,
      email: auth.user.email,
    };
  }
}

@Module({
  imports: [AuthModule],
  controllers: [SessionAuthProbeController],
})
class SessionAuthProbeModule {}

describe('SessionAuthGuard (e2e)', () => {
  let app: INestApplication<App>;
  let sessionRows: Array<{
    sessionId: string;
    expiresAt: Date;
    revokedAt: Date | null;
    userId: string;
    fullName: string;
    email: string;
    phone: string;
    platformRole: 'USER';
    status: 'ACTIVE' | 'SUSPENDED';
    otpVerifiedAt: Date;
  }>;

  const probePath = `/${API_PREFIX}/session-auth-probe`;

  beforeEach(async () => {
    sessionRows = [];

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, SessionAuthProbeModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(DatabaseService)
      .useValue({
        db: {
          select: jest.fn(() => ({
            from: jest.fn(() => ({
              innerJoin: jest.fn(() => ({
                where: jest.fn(() => ({
                  limit: jest.fn(() => Promise.resolve([...sessionRows])),
                })),
              })),
            })),
          })),
        },
        ping: jest.fn().mockResolvedValue(undefined),
        onModuleDestroy: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns 401 without a valid session', () => {
    return request(app.getHttpServer())
      .get(probePath)
      .expect(401)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 401,
          success: false,
          message: SESSION_UNAUTHORIZED_MESSAGE,
          errors: [],
          path: probePath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('reaches the controller with a valid session', () => {
    sessionRows = [
      {
        sessionId: 'session-1',
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        userId: 'user-1',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ];

    return request(app.getHttpServer())
      .get(probePath)
      .set('Authorization', 'Bearer opaque-session-token')
      .expect(200)
      .expect({
        success: true,
        message: 'Operation completed successfully',
        data: {
          userId: 'user-1',
          sessionId: 'session-1',
          email: 'ada@example.com',
        },
      });
  });
});

type E2eSessionRow = {
  tokenHash: string;
  sessionId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  platformRole: 'USER';
  status: 'ACTIVE';
  otpVerifiedAt: Date;
};

function extractSqlParam(condition: unknown): string | undefined {
  if (condition === null || typeof condition !== 'object') {
    return undefined;
  }

  const chunks = (condition as { queryChunks?: unknown[] }).queryChunks;
  if (!Array.isArray(chunks)) {
    return undefined;
  }

  for (const chunk of chunks) {
    if (
      chunk !== null &&
      typeof chunk === 'object' &&
      'encoder' in chunk &&
      'value' in chunk &&
      typeof (chunk as { value: unknown }).value === 'string'
    ) {
      return (chunk as { value: string }).value;
    }
  }

  return undefined;
}

function createSessionDatabaseMock(store: E2eSessionRow[]) {
  return {
    db: {
      select: jest.fn(() => ({
        from: jest.fn(() => ({
          innerJoin: jest.fn(() => ({
            where: jest.fn((condition: unknown) => ({
              limit: jest.fn(() => {
                const tokenHash = extractSqlParam(condition);
                const row = store.find(
                  (session) => session.tokenHash === tokenHash,
                );
                if (row === undefined) {
                  return Promise.resolve([]);
                }

                return Promise.resolve([
                  {
                    sessionId: row.sessionId,
                    expiresAt: row.expiresAt,
                    revokedAt: row.revokedAt,
                    userId: row.userId,
                    fullName: row.fullName,
                    email: row.email,
                    phone: row.phone,
                    platformRole: row.platformRole,
                    status: row.status,
                    otpVerifiedAt: row.otpVerifiedAt,
                  },
                ]);
              }),
            })),
          })),
        })),
      })),
      update: jest.fn(() => ({
        set: jest.fn((values: Record<string, unknown>) => ({
          where: jest.fn((condition: unknown) => {
            const sessionId = extractSqlParam(condition);
            const row = store.find(
              (session) => session.sessionId === sessionId,
            );
            if (row !== undefined && 'revokedAt' in values) {
              row.revokedAt = values.revokedAt as Date;
            }
            return Promise.resolve(undefined);
          }),
        })),
      })),
    },
    ping: jest.fn().mockResolvedValue(undefined),
    onModuleDestroy: jest.fn().mockResolvedValue(undefined),
  };
}

describe('POST /api/v1/auth/logout (e2e)', () => {
  let app: INestApplication<App>;
  let store: E2eSessionRow[];

  const logoutPath = `/${API_PREFIX}/auth/logout`;
  const probePath = `/${API_PREFIX}/session-auth-probe`;
  const tokenA = 'opaque-session-token-a';
  const tokenB = 'opaque-session-token-b';

  beforeEach(async () => {
    store = [];

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, SessionAuthProbeModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(DatabaseService)
      .useValue(createSessionDatabaseMock(store))
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function pushSession(
    token: string,
    sessionId: string,
    overrides: Partial<E2eSessionRow> = {},
  ): void {
    store.push({
      tokenHash: hashSessionToken(token),
      sessionId,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      userId: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      ...overrides,
    });
  }

  it('returns 401 without a token', () => {
    return request(app.getHttpServer())
      .post(logoutPath)
      .expect(401)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 401,
          success: false,
          message: SESSION_UNAUTHORIZED_MESSAGE,
          errors: [],
          path: logoutPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('returns 401 with an invalid token', () => {
    return request(app.getHttpServer())
      .post(logoutPath)
      .set('Authorization', 'Bearer unknown-token')
      .expect(401)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(SESSION_UNAUTHORIZED_MESSAGE);
      });
  });

  it('returns success for a valid token', () => {
    pushSession(tokenA, 'session-1');

    return request(app.getHttpServer())
      .post(logoutPath)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200)
      .expect({
        success: true,
        message: LOGOUT_SUCCESS_MESSAGE,
        data: null,
      })
      .expect(() => {
        expect(store[0]?.revokedAt).toBeInstanceOf(Date);
      });
  });

  it('rejects the same token on a subsequent protected request', async () => {
    pushSession(tokenA, 'session-1');

    await request(app.getHttpServer())
      .post(logoutPath)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(probePath)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(401)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(SESSION_UNAUTHORIZED_MESSAGE);
      });
  });

  it('keeps another active session for the same user valid', async () => {
    pushSession(tokenA, 'session-1');
    pushSession(tokenB, 'session-2');

    await request(app.getHttpServer())
      .post(logoutPath)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    expect(store[0]?.revokedAt).toBeInstanceOf(Date);
    expect(store[1]?.revokedAt).toBeNull();

    await request(app.getHttpServer())
      .get(probePath)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200)
      .expect({
        success: true,
        message: 'Operation completed successfully',
        data: {
          userId: 'user-1',
          sessionId: 'session-2',
          email: 'ada@example.com',
        },
      });
  });
});

describe('GET /api/v1/auth/profile (e2e)', () => {
  let app: INestApplication<App>;
  let store: E2eSessionRow[];
  let getProfileMock: jest.Mock;

  const profilePath = `/${API_PREFIX}/auth/profile`;
  const token = 'opaque-session-token-profile';

  const profileUser = {
    id: 'user-1',
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+14155552671',
    profilePicUrl: null,
    platformRole: 'USER' as const,
    status: 'ACTIVE' as const,
    otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  beforeEach(async () => {
    store = [];
    getProfileMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, SessionAuthProbeModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(DatabaseService)
      .useValue(createSessionDatabaseMock(store))
      .overrideProvider(AuthService)
      .useValue({ getProfile: getProfileMock })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function pushSession(overrides: Partial<E2eSessionRow> = {}): void {
    store.push({
      tokenHash: hashSessionToken(token),
      sessionId: 'session-1',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      userId: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      ...overrides,
    });
  }

  it('returns 401 without a token', () => {
    return request(app.getHttpServer())
      .get(profilePath)
      .expect(401)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 401,
          success: false,
          message: SESSION_UNAUTHORIZED_MESSAGE,
          errors: [],
          path: profilePath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('returns 401 with an invalid token', () => {
    return request(app.getHttpServer())
      .get(profilePath)
      .set('Authorization', 'Bearer unknown-token')
      .expect(401)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(SESSION_UNAUTHORIZED_MESSAGE);
      });
  });

  it('returns the profile for a valid token', () => {
    pushSession();
    getProfileMock.mockResolvedValueOnce({
      user: profileUser,
      organizations: [],
    });

    return request(app.getHttpServer())
      .get(profilePath)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          success: true,
          message: PROFILE_SUCCESS_MESSAGE,
          data: {
            user: {
              ...profileUser,
              otpVerifiedAt: '2026-01-01T00:00:00.000Z',
            },
            organizations: [],
          },
        });
        expect(getProfileMock).toHaveBeenCalledWith(
          expect.objectContaining({
            userId: 'user-1',
            sessionId: 'session-1',
          }) as unknown,
        );
      });
  });

  it('returns user and organization context without sensitive fields', () => {
    pushSession();
    getProfileMock.mockResolvedValueOnce({
      user: profileUser,
      organizations: [
        {
          id: 'org-1',
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'PENDING_VERIFICATION',
          membership: {
            id: 'membership-1',
            role: 'OWNER',
            status: 'ACTIVE',
          },
          location: { isConfigured: true },
          onboarding: { status: 'COMPLETE', nextStep: null },
        },
        {
          id: 'org-2',
          name: 'City Shelter',
          type: 'NGO',
          capability: 'RECEIVE',
          status: 'ACTIVE',
          membership: {
            id: 'membership-2',
            role: 'MANAGER',
            status: 'ACTIVE',
          },
          location: { isConfigured: false },
          onboarding: { status: 'INCOMPLETE', nextStep: 'ADD_LOCATION' },
        },
      ],
    });

    return request(app.getHttpServer())
      .get(profilePath)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect(
        (response: {
          body: {
            data: {
              user: { email: string };
              organizations: Array<{ status: string }>;
            };
          };
        }) => {
          expect(response.body.data.user.email).toBe('ada@example.com');
          expect(response.body.data.organizations).toHaveLength(2);
          expect(response.body.data.organizations[0]?.status).toBe(
            'PENDING_VERIFICATION',
          );
          expect(JSON.stringify(response.body)).not.toContain('passwordHash');
          expect(JSON.stringify(response.body)).not.toContain('tokenHash');
          expect(JSON.stringify(response.body)).not.toContain('sessionToken');
        },
      );
  });

  it('returns an empty organizations array correctly', () => {
    pushSession();
    getProfileMock.mockResolvedValueOnce({
      user: profileUser,
      organizations: [],
    });

    return request(app.getHttpServer())
      .get(profilePath)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect((response: { body: { data: { organizations: unknown[] } } }) => {
        expect(response.body.data.organizations).toEqual([]);
      });
  });
});

describe('GET /api/v1/organizations/types (e2e)', () => {
  let app: INestApplication<App>;
  let store: E2eSessionRow[];

  const typesPath = `/${API_PREFIX}/organizations/types`;
  const token = 'opaque-session-token-org-types';

  beforeEach(async () => {
    store = [];

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(DatabaseService)
      .useValue(createSessionDatabaseMock(store))
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function pushSession(): void {
    store.push({
      tokenHash: hashSessionToken(token),
      sessionId: 'session-org-types',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      userId: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  }

  it('returns 401 without a token', () => {
    return request(app.getHttpServer())
      .get(typesPath)
      .expect(401)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 401,
          success: false,
          message: SESSION_UNAUTHORIZED_MESSAGE,
          errors: [],
          path: typesPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('returns 401 with an invalid token', () => {
    return request(app.getHttpServer())
      .get(typesPath)
      .set('Authorization', 'Bearer unknown-token')
      .expect(401)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(SESSION_UNAUTHORIZED_MESSAGE);
      });
  });

  it('returns participation types for a valid session', () => {
    pushSession();

    return request(app.getHttpServer())
      .get(typesPath)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect(
        (response: {
          body: {
            success: boolean;
            message: string;
            data: {
              participationTypes: Array<{
                key: string;
                organizationTypes: Array<{
                  value: string;
                  capability: string;
                }>;
              }>;
            };
          };
        }) => {
          expect(response.body.success).toBe(true);
          expect(response.body.message).toBe(
            ORGANIZATION_TYPES_SUCCESS_MESSAGE,
          );
          expect(
            response.body.data.participationTypes.map((group) => group.key),
          ).toEqual([
            'HOUSEHOLD',
            'BUSINESS',
            'NGO',
            'TRANSPORT',
            'COLLECTION_CENTER',
          ]);
          expect(
            response.body.data.participationTypes.find(
              (group) => group.key === 'COLLECTION_CENTER',
            )?.organizationTypes[0],
          ).toEqual({
            value: 'COLLECTION_CENTER',
            label: 'Collection Center',
            capability: 'RECEIVE',
          });
          expect(
            response.body.data.participationTypes.find(
              (group) => group.key === 'TRANSPORT',
            )?.organizationTypes[0]?.capability,
          ).toBe('TRANSPORT');
          expect(JSON.stringify(response.body)).not.toContain('VOLUNTEER');
        },
      );
  });
});

describe('POST /api/v1/organizations (e2e)', () => {
  let app: INestApplication<App>;
  let store: E2eSessionRow[];
  let createMock: jest.Mock;

  const createPath = `/${API_PREFIX}/organizations`;
  const token = 'opaque-session-token-create-org';

  beforeEach(async () => {
    store = [];
    createMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(DatabaseService)
      .useValue(createSessionDatabaseMock(store))
      .overrideProvider(OrganizationsService)
      .useValue({
        listTypes: jest.fn(),
        create: createMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function pushSession(): void {
    store.push({
      tokenHash: hashSessionToken(token),
      sessionId: 'session-create-org',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      userId: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  }

  it('returns 401 without a token', () => {
    return request(app.getHttpServer())
      .post(createPath)
      .send({ name: 'My Restaurant', type: 'RESTAURANT' })
      .expect(401)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 401,
          success: false,
          message: SESSION_UNAUTHORIZED_MESSAGE,
          errors: [],
          path: createPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
      });
  });

  it('returns 401 with an invalid token', () => {
    return request(app.getHttpServer())
      .post(createPath)
      .set('Authorization', 'Bearer unknown-token')
      .send({ name: 'My Restaurant', type: 'RESTAURANT' })
      .expect(401)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(SESSION_UNAUTHORIZED_MESSAGE);
      });
  });

  it('creates an organization for a valid session using authenticated userId', () => {
    pushSession();
    createMock.mockResolvedValueOnce({
      organization: {
        id: 'org-1',
        name: 'My Restaurant',
        type: 'RESTAURANT',
        capability: 'DONATE',
        status: 'PENDING_VERIFICATION',
      },
      membership: {
        id: 'membership-1',
        role: 'OWNER',
        status: 'ACTIVE',
      },
    });

    return request(app.getHttpServer())
      .post(createPath)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'My Restaurant', type: 'RESTAURANT' })
      .expect(201)
      .expect((response) => {
        expect(response.body).toEqual({
          success: true,
          message: CREATE_ORGANIZATION_SUCCESS_MESSAGE,
          data: {
            organization: {
              id: 'org-1',
              name: 'My Restaurant',
              type: 'RESTAURANT',
              capability: 'DONATE',
              status: 'PENDING_VERIFICATION',
            },
            membership: {
              id: 'membership-1',
              role: 'OWNER',
              status: 'ACTIVE',
            },
          },
        });
        expect(createMock).toHaveBeenCalledWith(
          expect.objectContaining({
            userId: 'user-1',
            sessionId: 'session-create-org',
          }) as unknown,
          { name: 'My Restaurant', type: 'RESTAURANT' },
        );
      });
  });

  it('rejects client-supplied capability, role, status, and userId', () => {
    pushSession();

    return request(app.getHttpServer())
      .post(createPath)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'My Restaurant',
        type: 'RESTAURANT',
        capability: 'TRANSPORT',
        role: 'ADMIN',
        status: 'ACTIVE',
        userId: 'attacker',
      })
      .expect(400)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 400,
          success: false,
          message: VALIDATION_FAILED_MESSAGE,
          errors: expect.arrayContaining([
            expect.stringMatching(/capability/i) as unknown,
            expect.stringMatching(/role/i) as unknown,
            expect.stringMatching(/status/i) as unknown,
            expect.stringMatching(/userId/i) as unknown,
          ]) as unknown,
          path: createPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
        expect(createMock).not.toHaveBeenCalled();
      });
  });

  it('rejects an unsupported organization type', () => {
    pushSession();

    return request(app.getHttpServer())
      .post(createPath)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Volunteer Group', type: 'VOLUNTEER' })
      .expect(400)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(VALIDATION_FAILED_MESSAGE);
        expect(createMock).not.toHaveBeenCalled();
      });
  });
});

describe('POST /api/v1/organizations/:organizationId/locations (e2e)', () => {
  let app: INestApplication<App>;
  let store: E2eSessionRow[];
  let createLocationMock: jest.Mock;

  const organizationId = '22222222-2222-4222-8222-222222222222';
  const locationsPath = `/${API_PREFIX}/organizations/${organizationId}/locations`;
  const token = 'opaque-session-token-create-location';

  const validBody = {
    name: 'Main Kitchen',
    addressLine1: '12 MG Road',
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '560001',
    country: 'IN',
    latitude: 12.9716,
    longitude: 77.5946,
  };

  beforeEach(async () => {
    store = [];
    createLocationMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(DatabaseService)
      .useValue(createSessionDatabaseMock(store))
      .overrideProvider(OrganizationsService)
      .useValue({
        listTypes: jest.fn(),
        create: jest.fn(),
        createLocation: createLocationMock,
        listLocations: jest.fn(),
        getLocation: jest.fn(),
        updateLocation: jest.fn(),
        deleteLocation: jest.fn(),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function pushSession(): void {
    store.push({
      tokenHash: hashSessionToken(token),
      sessionId: 'session-create-location',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      userId: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  }

  it('returns 401 without a token', () => {
    return request(app.getHttpServer())
      .post(locationsPath)
      .send(validBody)
      .expect(401)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(SESSION_UNAUTHORIZED_MESSAGE);
      });
  });

  it('returns 401 with an invalid token', () => {
    return request(app.getHttpServer())
      .post(locationsPath)
      .set('Authorization', 'Bearer unknown-token')
      .send(validBody)
      .expect(401)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(SESSION_UNAUTHORIZED_MESSAGE);
      });
  });

  it('creates a location for an authorized member', () => {
    pushSession();
    createLocationMock.mockResolvedValueOnce({
      location: {
        id: 'location-1',
        organizationId,
        name: 'Main Kitchen',
        addressLine1: '12 MG Road',
        addressLine2: null,
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
        country: 'IN',
        latitude: 12.9716,
        longitude: 77.5946,
        isPrimary: true,
        status: 'ACTIVE',
        createdAt: new Date('2026-12-12T10:00:00.000Z'),
      },
    });

    return request(app.getHttpServer())
      .post(locationsPath)
      .set('Authorization', `Bearer ${token}`)
      .send(validBody)
      .expect(201)
      .expect(
        (response: {
          body: {
            success: boolean;
            message: string;
            data: {
              location: {
                latitude: number;
                longitude: number;
                [key: string]: unknown;
              };
            };
          };
        }) => {
          expect(response.body).toEqual({
            success: true,
            message: CREATE_ORGANIZATION_LOCATION_SUCCESS_MESSAGE,
            data: {
              location: {
                id: 'location-1',
                organizationId,
                name: 'Main Kitchen',
                addressLine1: '12 MG Road',
                addressLine2: null,
                city: 'Bengaluru',
                state: 'Karnataka',
                postalCode: '560001',
                country: 'IN',
                latitude: 12.9716,
                longitude: 77.5946,
                isPrimary: true,
                status: 'ACTIVE',
                createdAt: '2026-12-12T10:00:00.000Z',
              },
            },
          });
          expect(typeof response.body.data.location.latitude).toBe('number');
          expect(typeof response.body.data.location.longitude).toBe('number');
          expect(response.body.data.location.latitude).toBe(12.9716);
          expect(response.body.data.location.longitude).toBe(77.5946);
          expect(JSON.stringify(response.body)).not.toContain('ST_MakePoint');
          expect(JSON.stringify(response.body)).not.toContain('geography');
          expect(createLocationMock).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'user-1' }) as unknown,
            organizationId,
            expect.objectContaining({
              name: 'Main Kitchen',
              latitude: 12.9716,
              longitude: 77.5946,
            }) as unknown,
          );
        },
      );
  });

  it('returns 403 when MEMBER is not allowed to create a location', () => {
    pushSession();
    createLocationMock.mockRejectedValueOnce(
      new ForbiddenException(ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE),
    );

    return request(app.getHttpServer())
      .post(locationsPath)
      .set('Authorization', `Bearer ${token}`)
      .send(validBody)
      .expect(403)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(
          ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
        );
      });
  });

  it('returns 404 when the user does not belong to the organization', () => {
    pushSession();
    createLocationMock.mockRejectedValueOnce(
      new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE),
    );

    return request(app.getHttpServer())
      .post(locationsPath)
      .set('Authorization', `Bearer ${token}`)
      .send(validBody)
      .expect(404)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(ORGANIZATION_NOT_FOUND_MESSAGE);
      });
  });

  it('rejects invalid coordinates', () => {
    pushSession();

    return request(app.getHttpServer())
      .post(locationsPath)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...validBody,
        latitude: 120,
        longitude: 200,
      })
      .expect(400)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(VALIDATION_FAILED_MESSAGE);
        expect(createLocationMock).not.toHaveBeenCalled();
      });
  });

  it('rejects unknown request properties', () => {
    pushSession();

    return request(app.getHttpServer())
      .post(locationsPath)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...validBody,
        locality: 'Ward 12',
        userId: 'attacker',
      })
      .expect(400)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(VALIDATION_FAILED_MESSAGE);
        expect(createLocationMock).not.toHaveBeenCalled();
      });
  });
});

describe('Organization location management (e2e)', () => {
  let app: INestApplication<App>;
  let store: E2eSessionRow[];
  let listLocationsMock: jest.Mock;
  let getLocationMock: jest.Mock;
  let updateLocationMock: jest.Mock;
  let deleteLocationMock: jest.Mock;

  const organizationId = '22222222-2222-4222-8222-222222222222';
  const locationId = '44444444-4444-4444-8444-444444444444';
  const locationsPath = `/${API_PREFIX}/organizations/${organizationId}/locations`;
  const locationPath = `${locationsPath}/${locationId}`;
  const token = 'opaque-session-token-manage-location';

  const location = {
    id: locationId,
    organizationId,
    name: 'Main Kitchen',
    addressLine1: '12 MG Road',
    addressLine2: null,
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '560001',
    country: 'IN',
    latitude: 12.9716,
    longitude: 77.5946,
    isPrimary: true,
    status: 'ACTIVE',
    createdAt: new Date('2026-12-12T10:00:00.000Z'),
    updatedAt: new Date('2026-12-12T10:00:00.000Z'),
  };

  beforeEach(async () => {
    store = [];
    listLocationsMock = jest.fn();
    getLocationMock = jest.fn();
    updateLocationMock = jest.fn();
    deleteLocationMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(DatabaseService)
      .useValue(createSessionDatabaseMock(store))
      .overrideProvider(OrganizationsService)
      .useValue({
        listTypes: jest.fn(),
        create: jest.fn(),
        createLocation: jest.fn(),
        getDetail: jest.fn(),
        listLocations: listLocationsMock,
        getLocation: getLocationMock,
        updateLocation: updateLocationMock,
        deleteLocation: deleteLocationMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function pushSession(): void {
    store.push({
      tokenHash: hashSessionToken(token),
      sessionId: 'session-manage-location',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      userId: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  }

  it('returns 401 for location reads and mutations without a token', async () => {
    await request(app.getHttpServer()).get(locationsPath).expect(401);
    await request(app.getHttpServer()).get(locationPath).expect(401);
    await request(app.getHttpServer())
      .patch(locationPath)
      .send({ name: 'Warehouse' })
      .expect(401);
    await request(app.getHttpServer()).delete(locationPath).expect(401);
  });

  it('lists and fetches ACTIVE locations for an authenticated member', async () => {
    pushSession();
    listLocationsMock.mockResolvedValueOnce({ items: [location] });
    getLocationMock.mockResolvedValueOnce({ location });

    await request(app.getHttpServer())
      .get(locationsPath)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect((response: { body: { message: string; data: unknown } }) => {
        expect(response.body.message).toBe(
          ORGANIZATION_LOCATIONS_FETCHED_MESSAGE,
        );
        expect(response.body.data).toEqual({
          items: [
            {
              ...location,
              createdAt: '2026-12-12T10:00:00.000Z',
              updatedAt: '2026-12-12T10:00:00.000Z',
            },
          ],
        });
      });

    await request(app.getHttpServer())
      .get(locationPath)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(
          ORGANIZATION_LOCATION_FETCHED_MESSAGE,
        );
      });
  });

  it('updates and soft-deletes a location for an authenticated member', async () => {
    pushSession();
    updateLocationMock.mockResolvedValueOnce({
      location: { ...location, name: 'Warehouse' },
    });
    deleteLocationMock.mockResolvedValueOnce({
      location: { ...location, isPrimary: false, status: 'INACTIVE' },
    });

    await request(app.getHttpServer())
      .patch(locationPath)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Warehouse' })
      .expect(200)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(
          ORGANIZATION_LOCATION_UPDATED_MESSAGE,
        );
      });

    await request(app.getHttpServer())
      .delete(locationPath)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(
          ORGANIZATION_LOCATION_DELETED_MESSAGE,
        );
      });
  });

  it('rejects invalid UUIDs and invalid update payloads', async () => {
    pushSession();

    await request(app.getHttpServer())
      .get(`/${API_PREFIX}/organizations/not-a-uuid/locations`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    await request(app.getHttpServer())
      .patch(locationPath)
      .set('Authorization', `Bearer ${token}`)
      .send({ latitude: 120 })
      .expect(400)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(VALIDATION_FAILED_MESSAGE);
        expect(updateLocationMock).not.toHaveBeenCalled();
      });
    await request(app.getHttpServer())
      .patch(locationPath)
      .set('Authorization', `Bearer ${token}`)
      .send({ isPrimary: false, status: 'INACTIVE' })
      .expect(400);
  });

  it('returns 403 when MEMBER cannot mutate a location', async () => {
    pushSession();
    updateLocationMock.mockRejectedValueOnce(
      new ForbiddenException(ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE),
    );
    deleteLocationMock.mockRejectedValueOnce(
      new ForbiddenException(ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE),
    );

    await request(app.getHttpServer())
      .patch(locationPath)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Nope' })
      .expect(403);
    await request(app.getHttpServer())
      .delete(locationPath)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('returns 404 and 409 from the location service', async () => {
    pushSession();
    getLocationMock.mockRejectedValueOnce(
      new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE),
    );
    deleteLocationMock.mockRejectedValueOnce(
      new ConflictException(ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE),
    );

    await request(app.getHttpServer())
      .get(locationPath)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
    await request(app.getHttpServer())
      .delete(locationPath)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);
  });
});

describe('GET /api/v1/organizations/search (e2e)', () => {
  let app: INestApplication<App>;
  let store: E2eSessionRow[];
  let searchForApiMock: jest.Mock;
  let rateLimitConsume: jest.Mock;

  const searchPath = `/${API_PREFIX}/organizations/search`;
  const token = 'opaque-session-token-org-search';

  beforeEach(async () => {
    store = [];
    searchForApiMock = jest.fn();
    rateLimitConsume = jest.fn().mockResolvedValue({ allowed: true });

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue({ consume: rateLimitConsume })
      .overrideProvider(DatabaseService)
      .useValue(createSessionDatabaseMock(store))
      .overrideProvider(OrganizationSearchService)
      .useValue({
        search: jest.fn(),
        searchForApi: searchForApiMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function pushSession(): void {
    store.push({
      tokenHash: hashSessionToken(token),
      sessionId: 'session-org-search',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      userId: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  }

  it('returns 401 without a token', () => {
    return request(app.getHttpServer())
      .get(searchPath)
      .query({ q: 'NGO' })
      .expect(401)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 401,
          success: false,
          message: SESSION_UNAUTHORIZED_MESSAGE,
          errors: [],
          path: `${searchPath}?q=NGO`,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
        expect(searchForApiMock).not.toHaveBeenCalled();
      });
  });

  it('returns 401 with an invalid token', () => {
    return request(app.getHttpServer())
      .get(searchPath)
      .set('Authorization', 'Bearer unknown-token')
      .query({ q: 'NGO' })
      .expect(401)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(SESSION_UNAUTHORIZED_MESSAGE);
        expect(searchForApiMock).not.toHaveBeenCalled();
      });
  });

  it('rejects missing query and coordinates', () => {
    pushSession();

    return request(app.getHttpServer())
      .get(searchPath)
      .set('Authorization', `Bearer ${token}`)
      .expect(400)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 400,
          success: false,
          message: VALIDATION_FAILED_MESSAGE,
          errors: expect.arrayContaining([
            SEARCH_QUERY_OR_COORDINATES_MESSAGE,
          ]) as unknown,
          path: searchPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
        expect(searchForApiMock).not.toHaveBeenCalled();
      });
  });

  it('rejects only lat without lng', () => {
    pushSession();

    return request(app.getHttpServer())
      .get(searchPath)
      .set('Authorization', `Bearer ${token}`)
      .query({ q: 'NGO', lat: '19.076' })
      .expect(400)
      .expect((response) => {
        expect(response.body.message).toBe(VALIDATION_FAILED_MESSAGE);
        expect(response.body.errors).toEqual(
          expect.arrayContaining([SEARCH_LAT_LNG_PAIR_MESSAGE]),
        );
        expect(searchForApiMock).not.toHaveBeenCalled();
      });
  });

  it('rejects unknown query parameters', () => {
    pushSession();

    return request(app.getHttpServer())
      .get(searchPath)
      .set('Authorization', `Bearer ${token}`)
      .query({ q: 'NGO', radius: '5000' })
      .expect(400)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(VALIDATION_FAILED_MESSAGE);
        expect(searchForApiMock).not.toHaveBeenCalled();
      });
  });

  it('rejects out-of-range coordinates', () => {
    pushSession();

    return request(app.getHttpServer())
      .get(searchPath)
      .set('Authorization', `Bearer ${token}`)
      .query({ lat: '91', lng: '0' })
      .expect(400)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(VALIDATION_FAILED_MESSAGE);
        expect(searchForApiMock).not.toHaveBeenCalled();
      });
  });

  it('returns the search response contract for a valid session', () => {
    pushSession();
    searchForApiMock.mockResolvedValueOnce({
      items: [
        {
          organizationId: '0a222222-2222-4222-8222-222222222222',
          name: 'ABC NGO',
          organizationType: 'NGO',
          capability: 'RECEIVE',
          verificationBadge: 'VERIFIED',
          matchedLocation: {
            locationId: '0a222222-2222-4222-8222-222222222201',
            city: 'Mumbai',
            state: 'Maharashtra',
            country: 'IN',
          },
          distanceMeters: 2400,
          viewerRelationship: 'NO_RELATIONSHIP',
        },
      ],
      pagination: {
        limit: 20,
        hasMore: false,
        nextCursor: null,
      },
    });

    return request(app.getHttpServer())
      .get(searchPath)
      .set('Authorization', `Bearer ${token}`)
      .query({ q: 'NGO Delhi', lat: '19.076', lng: '72.8777', limit: '20' })
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          success: true,
          message: SEARCH_ORGANIZATIONS_SUCCESS_MESSAGE,
          data: {
            items: [
              {
                organizationId: '0a222222-2222-4222-8222-222222222222',
                name: 'ABC NGO',
                organizationType: 'NGO',
                capability: 'RECEIVE',
                verificationBadge: 'VERIFIED',
                matchedLocation: {
                  locationId: '0a222222-2222-4222-8222-222222222201',
                  city: 'Mumbai',
                  state: 'Maharashtra',
                  country: 'IN',
                },
                distanceMeters: 2400,
                viewerRelationship: 'NO_RELATIONSHIP',
              },
            ],
            pagination: {
              limit: 20,
              hasMore: false,
              nextCursor: null,
            },
          },
        });
        expect(searchForApiMock).toHaveBeenCalledWith({
          q: 'NGO Delhi',
          latitude: 19.076,
          longitude: 72.8777,
          limit: 20,
          cursor: undefined,
          viewerUserId: 'user-1',
        });
      });
  });

  it('returns cursor pagination fields in the response envelope', () => {
    pushSession();
    searchForApiMock.mockResolvedValueOnce({
      items: [
        {
          organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          name: 'First NGO',
          organizationType: 'NGO',
          capability: 'RECEIVE',
          verificationBadge: 'UNVERIFIED',
          matchedLocation: null,
          distanceMeters: null,
          viewerRelationship: 'MEMBER',
        },
      ],
      pagination: {
        limit: 1,
        hasMore: true,
        nextCursor: 'signed-next-cursor',
      },
    });

    return request(app.getHttpServer())
      .get(searchPath)
      .set('Authorization', `Bearer ${token}`)
      .query({ q: 'NGO', limit: '1', cursor: 'signed-prev-cursor' })
      .expect(200)
      .expect((response) => {
        expect(response.body.success).toBe(true);
        expect(response.body.data.pagination).toEqual({
          limit: 1,
          hasMore: true,
          nextCursor: 'signed-next-cursor',
        });
        expect(searchForApiMock).toHaveBeenCalledWith({
          q: 'NGO',
          latitude: undefined,
          longitude: undefined,
          limit: 1,
          cursor: 'signed-prev-cursor',
          viewerUserId: 'user-1',
        });
      });
  });

  it('surfaces nearby-intent coordinates-required errors from the service', () => {
    pushSession();
    searchForApiMock.mockRejectedValueOnce(
      new BadRequestException(SEARCH_COORDINATES_REQUIRED_MESSAGE),
    );

    return request(app.getHttpServer())
      .get(searchPath)
      .set('Authorization', `Bearer ${token}`)
      .query({ q: 'Hotel near me' })
      .expect(400)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(SEARCH_COORDINATES_REQUIRED_MESSAGE);
      });
  });

  it('returns 429 when the organization search rate limit is exceeded', () => {
    pushSession();
    rateLimitConsume.mockResolvedValueOnce({
      allowed: false,
      retryAfterSeconds: 42,
    });

    return request(app.getHttpServer())
      .get(searchPath)
      .set('Authorization', `Bearer ${token}`)
      .query({ q: 'NGO' })
      .expect(429)
      .expect('Retry-After', '42')
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 429,
          success: false,
          message: RATE_LIMIT_EXCEEDED_MESSAGE,
          errors: [],
          path: `${searchPath}?q=NGO`,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
        expect(searchForApiMock).not.toHaveBeenCalled();
      });
  });
});

describe('GET /api/v1/organizations/:organizationId (e2e)', () => {
  let app: INestApplication<App>;
  let store: E2eSessionRow[];
  let getDetailMock: jest.Mock;

  const organizationId = '0a222222-2222-4222-8222-222222222222';
  const locationId = '0a222222-2222-4222-8222-222222222201';
  const detailPath = `/${API_PREFIX}/organizations/${organizationId}`;
  const token = 'opaque-session-token-org-detail';

  beforeEach(async () => {
    store = [];
    getDetailMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(DatabaseService)
      .useValue(createSessionDatabaseMock(store))
      .overrideProvider(OrganizationsService)
      .useValue({
        listTypes: jest.fn(),
        create: jest.fn(),
        createLocation: jest.fn(),
        listLocations: jest.fn(),
        getLocation: jest.fn(),
        updateLocation: jest.fn(),
        deleteLocation: jest.fn(),
        getDetail: getDetailMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function pushSession(): void {
    store.push({
      tokenHash: hashSessionToken(token),
      sessionId: 'session-org-detail',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      userId: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  }

  it('returns 401 without a token', () => {
    return request(app.getHttpServer())
      .get(detailPath)
      .expect(401)
      .expect((response) => {
        expect(response.body).toEqual({
          statusCode: 401,
          success: false,
          message: SESSION_UNAUTHORIZED_MESSAGE,
          errors: [],
          path: detailPath,
          timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
        });
        expect(getDetailMock).not.toHaveBeenCalled();
      });
  });

  it('rejects an invalid organizationId UUID', () => {
    pushSession();

    return request(app.getHttpServer())
      .get(`/${API_PREFIX}/organizations/not-a-uuid`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toMatch(/uuid/i);
        expect(getDetailMock).not.toHaveBeenCalled();
      });
  });

  it('rejects an invalid locationId UUID', () => {
    pushSession();

    return request(app.getHttpServer())
      .get(detailPath)
      .query({ locationId: 'not-a-uuid' })
      .set('Authorization', `Bearer ${token}`)
      .expect(400)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(VALIDATION_FAILED_MESSAGE);
        expect(getDetailMock).not.toHaveBeenCalled();
      });
  });

  it('returns the detail response contract for a valid session', () => {
    pushSession();
    getDetailMock.mockResolvedValueOnce({
      organization: {
        id: organizationId,
        name: 'ABC NGO',
        type: 'NGO',
        capability: 'RECEIVE',
        verificationBadge: 'VERIFIED',
      },
      selectedLocation: {
        id: locationId,
        label: 'Main branch',
        addressLine1: '1 Marine Drive',
        addressLine2: null,
        city: 'Mumbai',
        state: 'Maharashtra',
        country: 'IN',
        postalCode: '400001',
      },
      otherLocations: [],
      viewerAccess: 'PUBLIC',
    });

    return request(app.getHttpServer())
      .get(detailPath)
      .query({ locationId })
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          success: true,
          message: ORGANIZATION_DETAIL_SUCCESS_MESSAGE,
          data: {
            organization: {
              id: organizationId,
              name: 'ABC NGO',
              type: 'NGO',
              capability: 'RECEIVE',
              verificationBadge: 'VERIFIED',
            },
            selectedLocation: {
              id: locationId,
              label: 'Main branch',
              addressLine1: '1 Marine Drive',
              addressLine2: null,
              city: 'Mumbai',
              state: 'Maharashtra',
              country: 'IN',
              postalCode: '400001',
            },
            otherLocations: [],
            viewerAccess: 'PUBLIC',
          },
        });
        expect(getDetailMock).toHaveBeenCalledWith(
          expect.objectContaining({
            userId: 'user-1',
            sessionId: 'session-org-detail',
          }) as unknown,
          organizationId,
          locationId,
        );
      });
  });

  it('returns 404 when the organization is inaccessible', () => {
    pushSession();
    getDetailMock.mockRejectedValueOnce(
      new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE),
    );

    return request(app.getHttpServer())
      .get(detailPath)
      .set('Authorization', `Bearer ${token}`)
      .expect(404)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(ORGANIZATION_NOT_FOUND_MESSAGE);
      });
  });
});

describe('Organization membership mutations (e2e)', () => {
  let app: INestApplication<App>;
  let store: E2eSessionRow[];
  let leaveMock: jest.Mock;
  let removeMemberMock: jest.Mock;
  let changeMemberRoleMock: jest.Mock;

  const organizationId = '22222222-2222-4222-8222-222222222222';
  const membershipId = '33333333-3333-4333-8333-333333333333';
  const leavePath = `/${API_PREFIX}/organizations/${organizationId}/leave`;
  const removePath = `/${API_PREFIX}/organizations/${organizationId}/members/${membershipId}`;
  const rolePath = `/${API_PREFIX}/organizations/${organizationId}/members/${membershipId}/role`;
  const token = 'opaque-session-token-membership-mutations';

  const inactiveMember = {
    membershipId,
    userId: 'user-1',
    fullName: 'Ada Lovelace',
    role: 'MEMBER',
    status: 'INACTIVE',
    startedAt: new Date('2026-12-01T10:00:00.000Z'),
    endedAt: new Date('2026-12-18T10:00:00.000Z'),
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    updatedAt: new Date('2026-12-18T10:00:00.000Z'),
  };

  beforeEach(async () => {
    store = [];
    leaveMock = jest.fn();
    removeMemberMock = jest.fn();
    changeMemberRoleMock = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HealthService)
      .useValue({ check: jest.fn().mockResolvedValue(healthyReport) })
      .overrideProvider(RateLimitService)
      .useValue(allowAllRateLimits)
      .overrideProvider(DatabaseService)
      .useValue(createSessionDatabaseMock(store))
      .overrideProvider(OrganizationMembersService)
      .useValue({
        leave: leaveMock,
        removeMember: removeMemberMock,
        changeMemberRole: changeMemberRoleMock,
        listMembers: jest.fn(),
        getMemberById: jest.fn(),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function pushSession(): void {
    store.push({
      tokenHash: hashSessionToken(token),
      sessionId: 'session-membership-mutations',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      userId: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  }

  it('returns 401 for leave, remove, and role change without a token', async () => {
    await request(app.getHttpServer()).post(leavePath).expect(401);
    await request(app.getHttpServer()).delete(removePath).expect(401);
    await request(app.getHttpServer())
      .patch(rolePath)
      .send({ role: 'MANAGER' })
      .expect(401);
    expect(leaveMock).not.toHaveBeenCalled();
    expect(removeMemberMock).not.toHaveBeenCalled();
    expect(changeMemberRoleMock).not.toHaveBeenCalled();
  });

  it('leaves an organization for a valid session', () => {
    pushSession();
    leaveMock.mockResolvedValueOnce(inactiveMember);

    return request(app.getHttpServer())
      .post(leavePath)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          success: true,
          message: ORGANIZATION_LEFT_MESSAGE,
          data: {
            ...inactiveMember,
            startedAt: inactiveMember.startedAt.toISOString(),
            endedAt: inactiveMember.endedAt.toISOString(),
            createdAt: inactiveMember.createdAt.toISOString(),
            updatedAt: inactiveMember.updatedAt.toISOString(),
          },
        });
        expect(leaveMock).toHaveBeenCalledWith(
          expect.objectContaining({ userId: 'user-1' }) as unknown,
          organizationId,
        );
      });
  });

  it('removes a member for a valid session', () => {
    pushSession();
    removeMemberMock.mockResolvedValueOnce(inactiveMember);

    return request(app.getHttpServer())
      .delete(removePath)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(ORGANIZATION_MEMBER_REMOVED_MESSAGE);
        expect(removeMemberMock).toHaveBeenCalledWith(
          expect.objectContaining({ userId: 'user-1' }) as unknown,
          organizationId,
          membershipId,
        );
      });
  });

  it('changes a member role for a valid session', () => {
    pushSession();
    changeMemberRoleMock.mockResolvedValueOnce({
      ...inactiveMember,
      role: 'MANAGER',
      status: 'ACTIVE',
      endedAt: null,
    });

    return request(app.getHttpServer())
      .patch(rolePath)
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'MANAGER' })
      .expect(200)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(
          ORGANIZATION_MEMBER_ROLE_UPDATED_MESSAGE,
        );
        expect(changeMemberRoleMock).toHaveBeenCalledWith(
          expect.objectContaining({ userId: 'user-1' }) as unknown,
          organizationId,
          membershipId,
          'MANAGER',
        );
      });
  });

  it('rejects OWNER and extra properties in the role body', async () => {
    pushSession();

    await request(app.getHttpServer())
      .patch(rolePath)
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'OWNER' })
      .expect(400);
    await request(app.getHttpServer())
      .patch(rolePath)
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'MANAGER', extra: true })
      .expect(400);
    expect(changeMemberRoleMock).not.toHaveBeenCalled();
  });

  it('returns 404 when leave cannot find an ACTIVE membership', () => {
    pushSession();
    leaveMock.mockRejectedValueOnce(
      new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE),
    );

    return request(app.getHttpServer())
      .post(leavePath)
      .set('Authorization', `Bearer ${token}`)
      .expect(404)
      .expect((response: { body: { message: string } }) => {
        expect(response.body.message).toBe(ORGANIZATION_NOT_FOUND_MESSAGE);
      });
  });
});
