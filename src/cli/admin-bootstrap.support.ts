import {
  ADMIN_BOOTSTRAP_NODE_ENVS,
  SUPER_ADMIN_UNSUPPORTED_NODE_ENV_MESSAGE,
  SUPER_ADMIN_UNEXPECTED_FAILURE_MESSAGE,
  type AdminBootstrapNodeEnv,
} from '../constants/admin-bootstrap.constants';

export class UnsupportedBootstrapNodeEnvError extends Error {
  constructor(raw: string) {
    super(
      `${SUPER_ADMIN_UNSUPPORTED_NODE_ENV_MESSAGE} Received: ${sanitizeEnvLabel(raw)}.`,
    );
    this.name = 'UnsupportedBootstrapNodeEnvError';
  }
}

/**
 * Resolves the bootstrap target environment.
 * Unset/blank → development. Mixed case is normalized.
 * Any other value is rejected (no silent fallback).
 */
export function resolveBootstrapNodeEnv(
  raw: string | undefined,
): AdminBootstrapNodeEnv {
  const trimmed = raw?.trim();
  if (trimmed === undefined || trimmed.length === 0) {
    return 'development';
  }

  const normalized = trimmed.toLowerCase();
  if (isAdminBootstrapNodeEnv(normalized)) {
    return normalized;
  }

  throw new UnsupportedBootstrapNodeEnvError(trimmed);
}

export function isAdminBootstrapNodeEnv(
  value: string,
): value is AdminBootstrapNodeEnv {
  return (ADMIN_BOOTSTRAP_NODE_ENVS as readonly string[]).includes(value);
}

/**
 * Operator-facing unexpected-failure line. Never includes driver text,
 * SQL, connection strings, passwords, or stacks.
 */
export function formatUnexpectedBootstrapFailure(error: unknown): string {
  return `${SUPER_ADMIN_UNEXPECTED_FAILURE_MESSAGE} (${classifyUnexpectedBootstrapError(error)})`;
}

export function classifyUnexpectedBootstrapError(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && isSafeErrorCode(code)) {
      return `code=${code}`;
    }
    if (typeof code === 'number' && Number.isFinite(code)) {
      return `code=${code}`;
    }
  }

  if (error instanceof Error) {
    const name = error.name.trim();
    if (name.length > 0 && name !== 'Error') {
      return `type=${name}`;
    }
  }

  return 'type=unknown';
}

/**
 * Ensures app.close() runs at most once, even if finally and signal handlers race.
 * Concurrent callers share the same in-flight or settled promise.
 */
export function createCloseOnce(
  close: () => Promise<void>,
): () => Promise<void> {
  let pending: Promise<void> | undefined;

  return () => {
    pending ??= close();
    return pending;
  };
}

function isSafeErrorCode(code: string): boolean {
  return (
    /^[0-9A-Z_]{1,32}$/i.test(code) &&
    !code.toLowerCase().includes('password') &&
    !code.toLowerCase().includes('secret')
  );
}

function sanitizeEnvLabel(raw: string): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  if (compact.length <= 32) {
    return compact;
  }

  return `${compact.slice(0, 32)}…`;
}
