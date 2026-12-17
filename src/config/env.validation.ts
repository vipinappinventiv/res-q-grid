import { RATE_LIMIT_HASH_SECRET_MIN_LENGTH } from '../common/rate-limit/rate-limit.constants';
import { ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH } from '../constants/organization-search.constants';
import { OTP_HASH_SECRET_MIN_LENGTH } from '../constants/otp.constants';
import {
  SESSION_TTL_SECONDS_DEFAULT,
  SESSION_TTL_SECONDS_MIN,
} from '../constants/session.constants';

const NODE_ENVS = ['development', 'qa', 'production'] as const;

export type NodeEnv = (typeof NODE_ENVS)[number];

export interface AppConfig {
  NODE_ENV: NodeEnv;
  PORT: number;
  DATABASE_URL: string;
  REDIS_URL: string;
  OTP_HASH_SECRET: string;
  RATE_LIMIT_HASH_SECRET: string;
  SEARCH_CURSOR_HMAC_SECRET: string;
  RESEND_API_KEY: string;
  RESEND_FROM_EMAIL: string;
  SESSION_TTL_SECONDS: number;
}

const MIN_PORT = 1;
const MAX_PORT = 65535;

export function validateEnv(config: Record<string, unknown>): AppConfig {
  const errors: string[] = [];
  const nodeEnv = parseNodeEnv(config.NODE_ENV, errors);
  const port = parsePort(config.PORT, errors);
  const databaseUrl = parseDatabaseUrl(config.DATABASE_URL, errors);
  const redisUrl = parseRedisUrl(config.REDIS_URL, errors);
  const otpHashSecret = parseOtpHashSecret(config.OTP_HASH_SECRET, errors);
  const rateLimitHashSecret = parseRateLimitHashSecret(
    config.RATE_LIMIT_HASH_SECRET,
    errors,
  );
  const searchCursorHmacSecret = parseSearchCursorHmacSecret(
    config.SEARCH_CURSOR_HMAC_SECRET,
    errors,
  );
  const resendApiKey = parseResendApiKey(config.RESEND_API_KEY, errors);
  const resendFromEmail = parseResendFromEmail(
    config.RESEND_FROM_EMAIL,
    errors,
  );
  const sessionTtlSeconds = parseSessionTtlSeconds(
    config.SESSION_TTL_SECONDS,
    errors,
  );

  if (
    errors.length > 0 ||
    nodeEnv === undefined ||
    port === undefined ||
    databaseUrl === undefined ||
    redisUrl === undefined ||
    otpHashSecret === undefined ||
    rateLimitHashSecret === undefined ||
    searchCursorHmacSecret === undefined ||
    resendApiKey === undefined ||
    resendFromEmail === undefined ||
    sessionTtlSeconds === undefined
  ) {
    throw new Error(errors.join('\n'));
  }

  return {
    NODE_ENV: nodeEnv,
    PORT: port,
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    OTP_HASH_SECRET: otpHashSecret,
    RATE_LIMIT_HASH_SECRET: rateLimitHashSecret,
    SEARCH_CURSOR_HMAC_SECRET: searchCursorHmacSecret,
    RESEND_API_KEY: resendApiKey,
    RESEND_FROM_EMAIL: resendFromEmail,
    SESSION_TTL_SECONDS: sessionTtlSeconds,
  };
}

function parseNodeEnv(value: unknown, errors: string[]): NodeEnv | undefined {
  if (isNodeEnv(value)) {
    return value;
  }

  errors.push('NODE_ENV must be development, qa, or production');
  return undefined;
}

function isNodeEnv(value: unknown): value is NodeEnv {
  return typeof value === 'string' && NODE_ENVS.includes(value as NodeEnv);
}

function parsePort(value: unknown, errors: string[]): number | undefined {
  const port = readPort(value);

  if (port === null) {
    errors.push(`PORT must be an integer between ${MIN_PORT} and ${MAX_PORT}`);
    return undefined;
  }

  return port;
}

function parseDatabaseUrl(
  value: unknown,
  errors: string[],
): string | undefined {
  const url = typeof value === 'string' ? value.trim() : '';

  try {
    const protocol = new URL(url).protocol;

    if (protocol === 'postgresql:' || protocol === 'postgres:') {
      return url;
    }
  } catch {
    // The message below covers a blank or unparseable value.
  }

  errors.push('DATABASE_URL must be a postgresql URL');
  return undefined;
}

function parseRedisUrl(value: unknown, errors: string[]): string | undefined {
  const url = typeof value === 'string' ? value.trim() : '';

  try {
    const protocol = new URL(url).protocol;

    if (protocol === 'redis:' || protocol === 'rediss:') {
      return url;
    }
  } catch {
    // The message below covers a blank or unparseable value.
  }

  errors.push('REDIS_URL must be a redis or rediss URL');
  return undefined;
}

function parseOtpHashSecret(
  value: unknown,
  errors: string[],
): string | undefined {
  if (typeof value === 'string') {
    const secret = value.trim();

    if (secret.length >= OTP_HASH_SECRET_MIN_LENGTH) {
      return secret;
    }
  }

  errors.push(
    `OTP_HASH_SECRET must be at least ${OTP_HASH_SECRET_MIN_LENGTH} characters`,
  );
  return undefined;
}

function parseRateLimitHashSecret(
  value: unknown,
  errors: string[],
): string | undefined {
  if (typeof value === 'string') {
    const secret = value.trim();

    if (secret.length >= RATE_LIMIT_HASH_SECRET_MIN_LENGTH) {
      return secret;
    }
  }

  errors.push(
    `RATE_LIMIT_HASH_SECRET must be at least ${RATE_LIMIT_HASH_SECRET_MIN_LENGTH} characters`,
  );
  return undefined;
}

function parseSearchCursorHmacSecret(
  value: unknown,
  errors: string[],
): string | undefined {
  if (typeof value === 'string') {
    const secret = value.trim();

    if (secret.length >= ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH) {
      return secret;
    }
  }

  errors.push(
    `SEARCH_CURSOR_HMAC_SECRET must be at least ${ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH} characters`,
  );
  return undefined;
}

function parseResendApiKey(
  value: unknown,
  errors: string[],
): string | undefined {
  if (typeof value === 'string') {
    const key = value.trim();

    if (key.startsWith('re_') && key.length > 3) {
      return key;
    }
  }

  errors.push('RESEND_API_KEY must be a non-empty Resend API key');
  return undefined;
}

function parseResendFromEmail(
  value: unknown,
  errors: string[],
): string | undefined {
  if (typeof value === 'string') {
    const from = value.trim();

    if (isEmailAddress(from) || isNamedEmailAddress(from)) {
      return from;
    }
  }

  errors.push(
    'RESEND_FROM_EMAIL must be an email or "Name <email@example.com>"',
  );
  return undefined;
}

function parseSessionTtlSeconds(
  value: unknown,
  errors: string[],
): number | undefined {
  if (value === undefined || value === null || value === '') {
    return SESSION_TTL_SECONDS_DEFAULT;
  }

  const ttl =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+$/.test(value.trim())
        ? Number(value.trim())
        : null;

  if (ttl !== null && Number.isInteger(ttl) && ttl >= SESSION_TTL_SECONDS_MIN) {
    return ttl;
  }

  errors.push(
    `SESSION_TTL_SECONDS must be an integer >= ${SESSION_TTL_SECONDS_MIN}`,
  );
  return undefined;
}

function isEmailAddress(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isNamedEmailAddress(value: string): boolean {
  return /^.+\s<[^\s@]+@[^\s@]+\.[^\s@]+>$/.test(value);
}

function readPort(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= MIN_PORT && value <= MAX_PORT
      ? value
      : null;
  }

  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) {
    return null;
  }

  const port = Number(value.trim());
  return port >= MIN_PORT && port <= MAX_PORT ? port : null;
}
