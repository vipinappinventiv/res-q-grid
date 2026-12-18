import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  decodeSignedCursorPayload,
  encodeSignedCursor,
  isCursorExpired,
} from '../../../common/cursor/signed-cursor';
import {
  ADMIN_USER_ORGANIZATIONS_CURSOR_HMAC_PURPOSE,
  ADMIN_USER_ORGANIZATIONS_CURSOR_TTL_SECONDS,
  ADMIN_USER_ORGANIZATIONS_CURSOR_VERSION,
} from '../../../constants/admin-users.constants';
import { ADMIN_USER_ORGANIZATIONS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';

export type AdminUserOrganizationsCursorScope = {
  userId: string;
};

export interface AdminUserOrganizationsCursorPayload {
  v: number;
  scopeHash: string;
  createdAt: string;
  id: string;
  exp: number;
}

export function hashAdminUserOrganizationsCursorScope(
  scope: AdminUserOrganizationsCursorScope,
): string {
  return createHash('sha256')
    .update(`admin-user-organizations:${scope.userId}`, 'utf8')
    .digest('hex');
}

export function encodeAdminUserOrganizationsCursor(input: {
  scope: AdminUserOrganizationsCursorScope;
  createdAt: Date;
  id: string;
  hmacSecret: string;
  nowMs?: number;
}): string {
  const nowMs = input.nowMs ?? Date.now();
  const payload: AdminUserOrganizationsCursorPayload = {
    v: ADMIN_USER_ORGANIZATIONS_CURSOR_VERSION,
    scopeHash: hashAdminUserOrganizationsCursorScope(input.scope),
    createdAt: input.createdAt.toISOString(),
    id: input.id,
    exp: Math.floor(nowMs / 1000) + ADMIN_USER_ORGANIZATIONS_CURSOR_TTL_SECONDS,
  };
  return encodeSignedCursor({
    purpose: ADMIN_USER_ORGANIZATIONS_CURSOR_HMAC_PURPOSE,
    payload,
    hmacSecret: input.hmacSecret,
  });
}

export function decodeAdminUserOrganizationsCursor(input: {
  cursor: string;
  scope: AdminUserOrganizationsCursorScope;
  hmacSecret: string;
  nowMs?: number;
}): { createdAt: Date; id: string } {
  const decoded = decodeSignedCursorPayload({
    cursor: input.cursor,
    purpose: ADMIN_USER_ORGANIZATIONS_CURSOR_HMAC_PURPOSE,
    hmacSecret: input.hmacSecret,
  });
  if (
    !decoded.ok ||
    typeof decoded.payload !== 'object' ||
    decoded.payload === null
  ) {
    throw invalidCursor();
  }

  const payload = decoded.payload as AdminUserOrganizationsCursorPayload;
  const nowMs = input.nowMs ?? Date.now();
  if (
    payload.v !== ADMIN_USER_ORGANIZATIONS_CURSOR_VERSION ||
    typeof payload.scopeHash !== 'string' ||
    typeof payload.createdAt !== 'string' ||
    typeof payload.id !== 'string' ||
    typeof payload.exp !== 'number' ||
    isCursorExpired(payload.exp, nowMs) ||
    payload.scopeHash !== hashAdminUserOrganizationsCursorScope(input.scope)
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

function invalidCursor(): BadRequestException {
  return new BadRequestException(
    ADMIN_USER_ORGANIZATIONS_CURSOR_INVALID_MESSAGE,
  );
}
