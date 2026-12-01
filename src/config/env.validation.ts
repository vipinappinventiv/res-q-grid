export interface AppConfig {
  PORT: number;
}

const DEFAULT_PORT = 3000;
const MIN_PORT = 1;
const MAX_PORT = 65535;

export function validateEnv(config: Record<string, unknown>): AppConfig {
  const port = parsePort(config.PORT ?? DEFAULT_PORT);

  if (port === null) {
    throw new Error(
      `PORT must be an integer between ${MIN_PORT} and ${MAX_PORT}`,
    );
  }

  return { PORT: port };
}

function parsePort(value: unknown): number | null {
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
