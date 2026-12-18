import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  decodeSignedCursorPayload,
  encodeSignedCursor,
  isCursorExpired,
} from '../../../common/cursor/signed-cursor';
import {
  ORGANIZATION_MEMBERS_CURSOR_HMAC_PURPOSE,
  ORGANIZATION_MEMBERS_CURSOR_TTL_SECONDS,
  ORGANIZATION_MEMBERS_CURSOR_VERSION,
} from '../../../constants/organization-members.constants';
import { ORGANIZATION_MEMBERS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';

export type OrganizationMembersCursorScope = {
  organizationId: string;
  /** Effective list filter: ACTIVE (default), INACTIVE, or ALL. */
  status: string;
};

export interface OrganizationMembersCursorPayload {
  v: number;
  scopeHash: string;
  createdAt: string;
  id: string;
  exp: number;
}

export function hashOrganizationMembersCursorScope(
  scope: OrganizationMembersCursorScope,
): string {
  return createHash('sha256')
    .update(
      `organization-members:${scope.organizationId}:${scope.status}`,
      'utf8',
    )
    .digest('hex');
}

export function encodeOrganizationMembersCursor(input: {
  scope: OrganizationMembersCursorScope;
  createdAt: Date;
  id: string;
  hmacSecret: string;
  nowMs?: number;
}): string {
  const nowMs = input.nowMs ?? Date.now();
  const payload: OrganizationMembersCursorPayload = {
    v: ORGANIZATION_MEMBERS_CURSOR_VERSION,
    scopeHash: hashOrganizationMembersCursorScope(input.scope),
    createdAt: input.createdAt.toISOString(),
    id: input.id,
    exp: Math.floor(nowMs / 1000) + ORGANIZATION_MEMBERS_CURSOR_TTL_SECONDS,
  };
  return encodeSignedCursor({
    purpose: ORGANIZATION_MEMBERS_CURSOR_HMAC_PURPOSE,
    payload,
    hmacSecret: input.hmacSecret,
  });
}

export function decodeOrganizationMembersCursor(input: {
  cursor: string;
  scope: OrganizationMembersCursorScope;
  hmacSecret: string;
  nowMs?: number;
}): { createdAt: Date; id: string } {
  const decoded = decodeSignedCursorPayload({
    cursor: input.cursor,
    purpose: ORGANIZATION_MEMBERS_CURSOR_HMAC_PURPOSE,
    hmacSecret: input.hmacSecret,
  });
  if (
    !decoded.ok ||
    typeof decoded.payload !== 'object' ||
    decoded.payload === null
  ) {
    throw invalidCursor();
  }

  const payload = decoded.payload as OrganizationMembersCursorPayload;
  const nowMs = input.nowMs ?? Date.now();
  if (
    payload.v !== ORGANIZATION_MEMBERS_CURSOR_VERSION ||
    typeof payload.scopeHash !== 'string' ||
    typeof payload.createdAt !== 'string' ||
    typeof payload.id !== 'string' ||
    typeof payload.exp !== 'number' ||
    isCursorExpired(payload.exp, nowMs) ||
    payload.scopeHash !== hashOrganizationMembersCursorScope(input.scope)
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
  return new BadRequestException(ORGANIZATION_MEMBERS_CURSOR_INVALID_MESSAGE);
}
