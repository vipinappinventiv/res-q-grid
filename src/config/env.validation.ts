import { OTP_HASH_SECRET_MIN_LENGTH } from '../constants/otp.constants';

const NODE_ENVS = ['development', 'qa', 'production'] as const;

export type NodeEnv = (typeof NODE_ENVS)[number];

export interface AppConfig {
  NODE_ENV: NodeEnv;
  PORT: number;
  DATABASE_URL: string;
  REDIS_URL: string;
  OTP_HASH_SECRET: string;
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

  if (
    errors.length > 0 ||
    nodeEnv === undefined ||
    port === undefined ||
    databaseUrl === undefined ||
    redisUrl === undefined ||
    otpHashSecret === undefined
  ) {
    throw new Error(errors.join('\n'));
  }

  return {
    NODE_ENV: nodeEnv,
    PORT: port,
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    OTP_HASH_SECRET: otpHashSecret,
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
