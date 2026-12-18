import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  ADMIN_USERS_CURSOR_HMAC_PURPOSE,
  ADMIN_USERS_CURSOR_TTL_SECONDS,
  ADMIN_USERS_CURSOR_VERSION,
} from '../../../constants/admin-users.constants';
import { ADMIN_USERS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';
import { ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH } from '../../../constants/organization-search.constants';

export type AdminUsersCursorScope = {
  q: string | null;
  status: string | null;
};

export interface AdminUsersCursorPayload {
  v: number;
  scopeHash: string;
  createdAt: string;
  id: string;
  exp: number;
}

export function hashAdminUsersCursorScope(
  scope: AdminUsersCursorScope,
): string {
  const payload = `admin-users:${scope.q ?? ''}:${scope.status ?? ''}`;
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function encodeAdminUsersCursor(input: {
  scope: AdminUsersCursorScope;
  createdAt: Date;
  id: string;
  hmacSecret: string;
  nowMs?: number;
}): string {
  assertSecret(input.hmacSecret);
  const nowMs = input.nowMs ?? Date.now();
  const payload: AdminUsersCursorPayload = {
    v: ADMIN_USERS_CURSOR_VERSION,
    scopeHash: hashAdminUsersCursorScope(input.scope),
    createdAt: input.createdAt.toISOString(),
    id: input.id,
    exp: Math.floor(nowMs / 1000) + ADMIN_USERS_CURSOR_TTL_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  return `${body}.${sign(body, input.hmacSecret)}`;
}

export function decodeAdminUsersCursor(input: {
  cursor: string;
  scope: AdminUsersCursorScope;
  hmacSecret: string;
  nowMs?: number;
}): { createdAt: Date; id: string } {
  assertSecret(input.hmacSecret);
  const parts = input.cursor.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw invalidCursor();
  }
  const [body, signature] = parts;
  if (!safeEqualUtf8(signature, sign(body, input.hmacSecret))) {
    throw invalidCursor();
  }

  let payload: AdminUsersCursorPayload;
  try {
    payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as AdminUsersCursorPayload;
  } catch {
    throw invalidCursor();
  }

  const nowMs = input.nowMs ?? Date.now();
  if (
    payload.v !== ADMIN_USERS_CURSOR_VERSION ||
    typeof payload.scopeHash !== 'string' ||
    typeof payload.createdAt !== 'string' ||
    typeof payload.id !== 'string' ||
    typeof payload.exp !== 'number' ||
    payload.exp * 1000 <= nowMs ||
    payload.scopeHash !== hashAdminUsersCursorScope(input.scope)
  ) {
    throw invalidCursor();
  }

  const createdAt = new Date(payload.createdAt);
  if (Number.isNaN(createdAt.getTime()) || !isUuid(payload.id)) {
    throw invalidCursor();
  }

  return { createdAt, id: payload.id };
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function sign(body: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(`${ADMIN_USERS_CURSOR_HMAC_PURPOSE}:${body}`, 'utf8')
    .digest('base64url');
}

function assertSecret(secret: string): void {
  if (secret.length < ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH) {
    throw new Error('Admin-users cursor HMAC secret is too short.');
  }
}

function safeEqualUtf8(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

function invalidCursor(): BadRequestException {
  return new BadRequestException(ADMIN_USERS_CURSOR_INVALID_MESSAGE);
}
