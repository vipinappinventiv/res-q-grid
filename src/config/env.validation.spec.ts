import { RATE_LIMIT_HASH_SECRET_MIN_LENGTH } from '../common/rate-limit/rate-limit.constants';
import { ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH } from '../constants/organization-search.constants';
import { OTP_HASH_SECRET_MIN_LENGTH } from '../constants/otp.constants';
import { SESSION_TTL_SECONDS_DEFAULT } from '../constants/session.constants';
import { validateEnv } from './env.validation';

const databaseUrl = 'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
const redisUrl = 'redis://localhost:6379';
const otpHashSecret = 'test-only-otp-hash-secret-32chars!';
const rateLimitHashSecret = 'test-only-rate-limit-hash-secret!!';
const searchCursorHmacSecret = 'test-only-search-cursor-hmac-secret!!';
const resendApiKey = 're_test_ci_only_not_a_real_key';
const resendFromEmail = 'ResQGrid <onboarding@resend.dev>';

function config(overrides: Record<string, unknown> = {}) {
  return {
    NODE_ENV: 'development',
    PORT: '3000',
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    OTP_HASH_SECRET: otpHashSecret,
    RATE_LIMIT_HASH_SECRET: rateLimitHashSecret,
    SEARCH_CURSOR_HMAC_SECRET: searchCursorHmacSecret,
    RESEND_API_KEY: resendApiKey,
    RESEND_FROM_EMAIL: resendFromEmail,
    ...overrides,
  };
}

describe('validateEnv', () => {
  it('accepts a development configuration', () => {
    expect(validateEnv(config())).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      OTP_HASH_SECRET: otpHashSecret,
      RATE_LIMIT_HASH_SECRET: rateLimitHashSecret,
      SEARCH_CURSOR_HMAC_SECRET: searchCursorHmacSecret,
      RESEND_API_KEY: resendApiKey,
      RESEND_FROM_EMAIL: resendFromEmail,
      SESSION_TTL_SECONDS: SESSION_TTL_SECONDS_DEFAULT,
    });
  });

  it('accepts a QA configuration', () => {
    expect(validateEnv(config({ NODE_ENV: 'qa', PORT: '3001' }))).toEqual({
      NODE_ENV: 'qa',
      PORT: 3001,
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      OTP_HASH_SECRET: otpHashSecret,
      RATE_LIMIT_HASH_SECRET: rateLimitHashSecret,
      SEARCH_CURSOR_HMAC_SECRET: searchCursorHmacSecret,
      RESEND_API_KEY: resendApiKey,
      RESEND_FROM_EMAIL: resendFromEmail,
      SESSION_TTL_SECONDS: SESSION_TTL_SECONDS_DEFAULT,
    });
  });

  it('accepts a production configuration', () => {
    expect(
      validateEnv(config({ NODE_ENV: 'production', PORT: '3002' })),
    ).toEqual({
      NODE_ENV: 'production',
      PORT: 3002,
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      OTP_HASH_SECRET: otpHashSecret,
      RATE_LIMIT_HASH_SECRET: rateLimitHashSecret,
      SEARCH_CURSOR_HMAC_SECRET: searchCursorHmacSecret,
      RESEND_API_KEY: resendApiKey,
      RESEND_FROM_EMAIL: resendFromEmail,
      SESSION_TTL_SECONDS: SESSION_TTL_SECONDS_DEFAULT,
    });
  });

  it('accepts an explicit SESSION_TTL_SECONDS', () => {
    expect(
      validateEnv(config({ SESSION_TTL_SECONDS: '3600' })).SESSION_TTL_SECONDS,
    ).toBe(3600);
  });

  it('rejects SESSION_TTL_SECONDS below the minimum', () => {
    expect(() => validateEnv(config({ SESSION_TTL_SECONDS: '30' }))).toThrow(
      /SESSION_TTL_SECONDS/,
    );
  });

  it('accepts the postgres protocol', () => {
    const url = 'postgres://resqgrid:resqgrid@localhost:5432/resqgrid';

    expect(validateEnv(config({ DATABASE_URL: url })).DATABASE_URL).toBe(url);
  });

  it('accepts the rediss protocol', () => {
    const url = 'rediss://:secret@redis.example:6379/0';

    expect(validateEnv(config({ REDIS_URL: url })).REDIS_URL).toBe(url);
  });

  it('accepts a plain RESEND_FROM_EMAIL address', () => {
    expect(
      validateEnv(config({ RESEND_FROM_EMAIL: 'noreply@example.com' }))
        .RESEND_FROM_EMAIL,
    ).toBe('noreply@example.com');
  });

  it('rejects a missing configuration', () => {
    expect(() => validateEnv({})).toThrow(
      [
        'NODE_ENV must be development, qa, or production',
        'PORT must be an integer between 1 and 65535',
        'DATABASE_URL must be a postgresql URL',
        'REDIS_URL must be a redis or rediss URL',
        `OTP_HASH_SECRET must be at least ${OTP_HASH_SECRET_MIN_LENGTH} characters`,
        `RATE_LIMIT_HASH_SECRET must be at least ${RATE_LIMIT_HASH_SECRET_MIN_LENGTH} characters`,
        `SEARCH_CURSOR_HMAC_SECRET must be at least ${ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH} characters`,
        'RESEND_API_KEY must be a non-empty Resend API key',
        'RESEND_FROM_EMAIL must be an email or "Name <email@example.com>"',
      ].join('\n'),
    );
  });

  it.each(['0', '65536', '3000.5', '', 'abc'])(
    'rejects port value %j',
    (port) => {
      expect(() => validateEnv(config({ PORT: port }))).toThrow(
        'PORT must be an integer between 1 and 65535',
      );
    },
  );

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv(config({ NODE_ENV: 'staging' }))).toThrow(
      'NODE_ENV must be development, qa, or production',
    );
  });

  it.each(['', 'http://localhost/resqgrid', 'not a url'])(
    'rejects database URL %j',
    (url) => {
      expect(() => validateEnv(config({ DATABASE_URL: url }))).toThrow(
        'DATABASE_URL must be a postgresql URL',
      );
    },
  );

  it.each([
    '',
    'http://localhost:6379',
    'postgres://localhost:6379',
    'not a url',
  ])('rejects redis URL %j', (url) => {
    expect(() => validateEnv(config({ REDIS_URL: url }))).toThrow(
      'REDIS_URL must be a redis or rediss URL',
    );
  });

  it.each(['', 'short', 'x'.repeat(OTP_HASH_SECRET_MIN_LENGTH - 1)])(
    'rejects OTP_HASH_SECRET value %j',
    (secret) => {
      expect(() => validateEnv(config({ OTP_HASH_SECRET: secret }))).toThrow(
        `OTP_HASH_SECRET must be at least ${OTP_HASH_SECRET_MIN_LENGTH} characters`,
      );
    },
  );

  it.each(['', 'short', 'x'.repeat(RATE_LIMIT_HASH_SECRET_MIN_LENGTH - 1)])(
    'rejects RATE_LIMIT_HASH_SECRET value %j',
    (secret) => {
      expect(() =>
        validateEnv(config({ RATE_LIMIT_HASH_SECRET: secret })),
      ).toThrow(
        `RATE_LIMIT_HASH_SECRET must be at least ${RATE_LIMIT_HASH_SECRET_MIN_LENGTH} characters`,
      );
    },
  );

  it.each([
    '',
    'short',
    'x'.repeat(ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH - 1),
  ])('rejects SEARCH_CURSOR_HMAC_SECRET value %j', (secret) => {
    expect(() =>
      validateEnv(config({ SEARCH_CURSOR_HMAC_SECRET: secret })),
    ).toThrow(
      `SEARCH_CURSOR_HMAC_SECRET must be at least ${ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH} characters`,
    );
  });

  it.each(['', 'not-a-key', 'rk_test'])(
    'rejects RESEND_API_KEY value %j',
    (key) => {
      expect(() => validateEnv(config({ RESEND_API_KEY: key }))).toThrow(
        'RESEND_API_KEY must be a non-empty Resend API key',
      );
    },
  );

  it.each(['', 'not-an-email', 'ResQGrid <>', 'Name only'])(
    'rejects RESEND_FROM_EMAIL value %j',
    (from) => {
      expect(() => validateEnv(config({ RESEND_FROM_EMAIL: from }))).toThrow(
        'RESEND_FROM_EMAIL must be an email or "Name <email@example.com>"',
      );
    },
  );
});
