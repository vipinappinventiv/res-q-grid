import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  decodeSignedCursorPayload,
  encodeSignedCursor,
  isCursorExpired,
} from '../../../common/cursor/signed-cursor';
import {
  ADMIN_ORGANIZATIONS_CURSOR_HMAC_PURPOSE,
  ADMIN_ORGANIZATIONS_CURSOR_TTL_SECONDS,
  ADMIN_ORGANIZATIONS_CURSOR_VERSION,
} from '../../../constants/admin-organizations.constants';
import { ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';

export type AdminOrganizationsCursorScope = {
  q: string | null;
  type: string | null;
  capability: string | null;
  status: string | null;
};

export interface AdminOrganizationsCursorPayload {
  v: number;
  scopeHash: string;
  createdAt: string;
  id: string;
  exp: number;
}

export function hashAdminOrganizationsCursorScope(
  scope: AdminOrganizationsCursorScope,
): string {
  const payload = `admin-organizations:${scope.q ?? ''}:${scope.type ?? ''}:${scope.capability ?? ''}:${scope.status ?? ''}`;
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function encodeAdminOrganizationsCursor(input: {
  scope: AdminOrganizationsCursorScope;
  createdAt: Date;
  id: string;
  hmacSecret: string;
  nowMs?: number;
}): string {
  const nowMs = input.nowMs ?? Date.now();
  const payload: AdminOrganizationsCursorPayload = {
    v: ADMIN_ORGANIZATIONS_CURSOR_VERSION,
    scopeHash: hashAdminOrganizationsCursorScope(input.scope),
    createdAt: input.createdAt.toISOString(),
    id: input.id,
    exp: Math.floor(nowMs / 1000) + ADMIN_ORGANIZATIONS_CURSOR_TTL_SECONDS,
  };
  return encodeSignedCursor({
    purpose: ADMIN_ORGANIZATIONS_CURSOR_HMAC_PURPOSE,
    payload,
    hmacSecret: input.hmacSecret,
  });
}

export function decodeAdminOrganizationsCursor(input: {
  cursor: string;
  scope: AdminOrganizationsCursorScope;
  hmacSecret: string;
  nowMs?: number;
}): { createdAt: Date; id: string } {
  const decoded = decodeSignedCursorPayload({
    cursor: input.cursor,
    purpose: ADMIN_ORGANIZATIONS_CURSOR_HMAC_PURPOSE,
    hmacSecret: input.hmacSecret,
  });
  if (
    !decoded.ok ||
    typeof decoded.payload !== 'object' ||
    decoded.payload === null
  ) {
    throw invalidCursor();
  }

  const payload = decoded.payload as AdminOrganizationsCursorPayload;
  const nowMs = input.nowMs ?? Date.now();
  if (
    payload.v !== ADMIN_ORGANIZATIONS_CURSOR_VERSION ||
    typeof payload.scopeHash !== 'string' ||
    typeof payload.createdAt !== 'string' ||
    typeof payload.id !== 'string' ||
    typeof payload.exp !== 'number' ||
    isCursorExpired(payload.exp, nowMs) ||
    payload.scopeHash !== hashAdminOrganizationsCursorScope(input.scope)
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
  return new BadRequestException(ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE);
}
