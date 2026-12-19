import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  decodeSignedCursorPayload,
  encodeSignedCursor,
  isCursorExpired,
} from '../../../common/cursor/signed-cursor';
import {
  ADMIN_AUDIT_LOGS_CURSOR_HMAC_PURPOSE,
  ADMIN_AUDIT_LOGS_CURSOR_TTL_SECONDS,
  ADMIN_AUDIT_LOGS_CURSOR_VERSION,
} from '../../../constants/admin-audit-logs.constants';
import { ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';

export type AdminAuditLogsCursorScope = {
  action: string | null;
  resourceType: string | null;
  resourceId: string | null;
  actorUserId: string | null;
  createdFrom: string | null;
  createdTo: string | null;
};

export interface AdminAuditLogsCursorPayload {
  v: number;
  scopeHash: string;
  createdAt: string;
  id: string;
  exp: number;
}

export function hashAdminAuditLogsCursorScope(
  scope: AdminAuditLogsCursorScope,
): string {
  const payload = `admin-audit-logs:${scope.action ?? ''}:${scope.resourceType ?? ''}:${scope.resourceId ?? ''}:${scope.actorUserId ?? ''}:${scope.createdFrom ?? ''}:${scope.createdTo ?? ''}`;
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function encodeAdminAuditLogsCursor(input: {
  scope: AdminAuditLogsCursorScope;
  createdAt: Date;
  id: string;
  hmacSecret: string;
  nowMs?: number;
}): string {
  const nowMs = input.nowMs ?? Date.now();
  const payload: AdminAuditLogsCursorPayload = {
    v: ADMIN_AUDIT_LOGS_CURSOR_VERSION,
    scopeHash: hashAdminAuditLogsCursorScope(input.scope),
    createdAt: input.createdAt.toISOString(),
    id: input.id,
    exp: Math.floor(nowMs / 1000) + ADMIN_AUDIT_LOGS_CURSOR_TTL_SECONDS,
  };
  return encodeSignedCursor({
    purpose: ADMIN_AUDIT_LOGS_CURSOR_HMAC_PURPOSE,
    payload,
    hmacSecret: input.hmacSecret,
  });
}

export function decodeAdminAuditLogsCursor(input: {
  cursor: string;
  scope: AdminAuditLogsCursorScope;
  hmacSecret: string;
  nowMs?: number;
}): { createdAt: Date; id: string } {
  const decoded = decodeSignedCursorPayload({
    cursor: input.cursor,
    purpose: ADMIN_AUDIT_LOGS_CURSOR_HMAC_PURPOSE,
    hmacSecret: input.hmacSecret,
  });
  if (
    !decoded.ok ||
    typeof decoded.payload !== 'object' ||
    decoded.payload === null
  ) {
    throw invalidCursor();
  }

  const payload = decoded.payload as AdminAuditLogsCursorPayload;
  const nowMs = input.nowMs ?? Date.now();
  if (
    payload.v !== ADMIN_AUDIT_LOGS_CURSOR_VERSION ||
    typeof payload.scopeHash !== 'string' ||
    typeof payload.createdAt !== 'string' ||
    typeof payload.id !== 'string' ||
    typeof payload.exp !== 'number' ||
    isCursorExpired(payload.exp, nowMs) ||
    payload.scopeHash !== hashAdminAuditLogsCursorScope(input.scope)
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
  return new BadRequestException(ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE);
}
