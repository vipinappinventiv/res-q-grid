import { createHmac, timingSafeEqual } from 'node:crypto';
import { CURSOR_HMAC_SECRET_MIN_LENGTH } from '../../constants/cursor.constants';

/**
 * Shared wire helpers for opaque signed cursors.
 *
 * Token format (unchanged across domains):
 *   base64url(JSON.stringify(payload)) + '.' + HMAC-SHA256(purpose + ':' + body)
 *
 * Domain modules own purpose strings, payload shapes, TTL, scope/intent rules,
 * and HTTP error messages. This module only owns signing and token structure.
 *
 * Secret validation matches env.validation: effective length is measured after
 * trim(). HMAC still uses the secret string as passed (ConfigService already
 * stores the trimmed value from SEARCH_CURSOR_HMAC_SECRET).
 */

export type SignedCursorDecodeResult =
  { ok: true; payload: unknown } | { ok: false };

export function assertCursorHmacSecret(
  secret: unknown,
): asserts secret is string {
  if (
    typeof secret !== 'string' ||
    secret.trim().length < CURSOR_HMAC_SECRET_MIN_LENGTH
  ) {
    throw new Error(
      `Cursor HMAC secret must be at least ${CURSOR_HMAC_SECRET_MIN_LENGTH} characters`,
    );
  }
}

/** HMAC-SHA256 over `${purpose}:${body}`, digest as base64url. */
export function signCursorBody(
  purpose: string,
  body: string,
  hmacSecret: string,
): string {
  return createHmac('sha256', hmacSecret)
    .update(`${purpose}:${body}`, 'utf8')
    .digest('base64url');
}

export function verifyCursorSignature(
  purpose: string,
  body: string,
  signature: string,
  hmacSecret: string,
): boolean {
  return safeEqualUtf8(signature, signCursorBody(purpose, body, hmacSecret));
}

export function encodeCursorPayloadJson(payload: unknown): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function parseCursorPayloadJson(body: string): SignedCursorDecodeResult {
  try {
    return {
      ok: true,
      payload: JSON.parse(Buffer.from(body, 'base64url').toString('utf8')),
    };
  } catch {
    return { ok: false };
  }
}

/**
 * Splits `body.signature`. Empty segments are rejected.
 */
export function splitSignedCursorToken(
  cursor: string,
): { body: string; signature: string } | null {
  const parts = cursor.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }
  return { body: parts[0], signature: parts[1] };
}

export function encodeSignedCursor(input: {
  purpose: string;
  payload: unknown;
  hmacSecret: string;
}): string {
  assertCursorHmacSecret(input.hmacSecret);
  const body = encodeCursorPayloadJson(input.payload);
  const signature = signCursorBody(input.purpose, body, input.hmacSecret);
  return `${body}.${signature}`;
}

/**
 * Verifies purpose-bound HMAC before parsing JSON.
 * Returns `{ ok: false }` for malformed tokens, bad signatures, or unparseable
 * bodies. Does not interpret payload fields (version, scope, expiry).
 */
export function decodeSignedCursorPayload(input: {
  cursor: string;
  purpose: string;
  hmacSecret: string;
}): SignedCursorDecodeResult {
  assertCursorHmacSecret(input.hmacSecret);

  const parts = splitSignedCursorToken(input.cursor);
  if (parts === null) {
    return { ok: false };
  }

  if (
    !verifyCursorSignature(
      input.purpose,
      parts.body,
      parts.signature,
      input.hmacSecret,
    )
  ) {
    return { ok: false };
  }

  return parseCursorPayloadJson(parts.body);
}

/** True when `exp` (unix seconds) is at or before `nowMs`. */
export function isCursorExpired(
  expUnixSeconds: number,
  nowMs: number,
): boolean {
  return expUnixSeconds * 1000 <= nowMs;
}

export function safeEqualUtf8(left: string, right: string): boolean {
  try {
    const leftBuf = Buffer.from(left, 'utf8');
    const rightBuf = Buffer.from(right, 'utf8');
    if (leftBuf.length !== rightBuf.length) {
      return false;
    }
    return timingSafeEqual(leftBuf, rightBuf);
  } catch {
    return false;
  }
}
