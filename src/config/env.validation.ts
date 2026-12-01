const NODE_ENVS = ['development', 'qa', 'production'] as const;

export type NodeEnv = (typeof NODE_ENVS)[number];

export interface AppConfig {
  NODE_ENV: NodeEnv;
  PORT: number;
}

const MIN_PORT = 1;
const MAX_PORT = 65535;

export function validateEnv(config: Record<string, unknown>): AppConfig {
  const errors: string[] = [];
  const nodeEnv = parseNodeEnv(config.NODE_ENV, errors);
  const port = parsePort(config.PORT, errors);

  if (errors.length > 0 || nodeEnv === undefined || port === undefined) {
    throw new Error(errors.join('\n'));
  }

  return {
    NODE_ENV: nodeEnv,
    PORT: port,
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
