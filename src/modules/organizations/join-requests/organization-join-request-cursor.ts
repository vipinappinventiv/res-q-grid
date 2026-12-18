import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  decodeSignedCursorPayload,
  encodeSignedCursor,
  isCursorExpired,
} from '../../../common/cursor/signed-cursor';
import {
  ORGANIZATION_JOIN_REQUEST_CURSOR_HMAC_PURPOSE,
  ORGANIZATION_JOIN_REQUEST_CURSOR_TTL_SECONDS,
  ORGANIZATION_JOIN_REQUEST_CURSOR_VERSION,
} from '../../../constants/organization-join-request.constants';
import { JOIN_REQUEST_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';

export type JoinRequestCursorScope =
  | { kind: 'incoming'; organizationId: string; status: string | null }
  | { kind: 'mine'; userId: string; status: string | null };

export interface JoinRequestCursorPayload {
  v: number;
  scopeHash: string;
  createdAt: string;
  id: string;
  exp: number;
}

export function hashJoinRequestCursorScope(
  scope: JoinRequestCursorScope,
): string {
  const payload =
    scope.kind === 'incoming'
      ? `incoming:${scope.organizationId}:${scope.status ?? ''}`
      : `mine:${scope.userId}:${scope.status ?? ''}`;
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function encodeJoinRequestCursor(input: {
  scope: JoinRequestCursorScope; //Kis list ke liye cursor bana rahe hain.
  createdAt: Date; //Last displayed record ka creation time
  id: string; //Last displayed record ki ID
  hmacSecret: string; //Token par digital signature lagane ke liye secret.
  nowMs?: number; //Current timestamp in milliseconds.
}): string {
  const nowMs = input.nowMs ?? Date.now();
  const payload: JoinRequestCursorPayload = {
    v: ORGANIZATION_JOIN_REQUEST_CURSOR_VERSION,
    scopeHash: hashJoinRequestCursorScope(input.scope),
    createdAt: input.createdAt.toISOString(),
    id: input.id,
    exp:
      Math.floor(nowMs / 1000) + ORGANIZATION_JOIN_REQUEST_CURSOR_TTL_SECONDS,
  };
  return encodeSignedCursor({
    purpose: ORGANIZATION_JOIN_REQUEST_CURSOR_HMAC_PURPOSE,
    payload,
    hmacSecret: input.hmacSecret,
  });
}

export function decodeJoinRequestCursor(input: {
  cursor: string;
  scope: JoinRequestCursorScope;
  hmacSecret: string;
  nowMs?: number;
}): { createdAt: Date; id: string } {
  const decoded = decodeSignedCursorPayload({
    cursor: input.cursor,
    purpose: ORGANIZATION_JOIN_REQUEST_CURSOR_HMAC_PURPOSE,
    hmacSecret: input.hmacSecret,
  });
  if (
    !decoded.ok ||
    typeof decoded.payload !== 'object' ||
    decoded.payload === null
  ) {
    throw invalidCursor();
  }

  const payload = decoded.payload as JoinRequestCursorPayload;
  const nowMs = input.nowMs ?? Date.now();
  if (
    payload.v !== ORGANIZATION_JOIN_REQUEST_CURSOR_VERSION ||
    typeof payload.scopeHash !== 'string' ||
    typeof payload.createdAt !== 'string' ||
    typeof payload.id !== 'string' ||
    typeof payload.exp !== 'number' ||
    isCursorExpired(payload.exp, nowMs) ||
    payload.scopeHash !== hashJoinRequestCursorScope(input.scope)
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
  return new BadRequestException(JOIN_REQUEST_CURSOR_INVALID_MESSAGE);
}

// Cursor pagination stores the position of the last record returned.
// The frontend sends this token to fetch the next page.

// Encode: Creates a signed, time-limited cursor containing
// the last record's createdAt, id, and list scope.

// Decode: Verifies cursor signature, expiry, version, and scope,
// then returns the last record's position.

// Scope hash prevents using a cursor with a different
// organization, user, or status filter.

// HMAC signature prevents clients from modifying cursor data.
// Base64URL only encodes the payload; it does not encrypt it.

// Keyset pagination uses the last record's sorting values
// to fetch the next page without OFFSET.
