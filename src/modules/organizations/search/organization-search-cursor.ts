import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  ORGANIZATION_SEARCH_COORDINATE_DECIMAL_PLACES,
  ORGANIZATION_SEARCH_CURSOR_HMAC_PURPOSE,
  ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH,
  ORGANIZATION_SEARCH_CURSOR_TTL_SECONDS,
  ORGANIZATION_SEARCH_RANKING_VERSION,
} from '../../../constants/organization-search.constants';
import { SEARCH_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';
import type {
  OrganizationSearchCursorPayload,
  OrganizationSearchIntent,
  OrganizationSearchIntentHashInput,
} from './organization-search.types';

export interface EncodeOrganizationSearchCursorInput {
  intentHash: string;
  rankScore: number;
  organizationId: string;
  hmacSecret: string;
  /** Injected for tests; defaults to Date.now(). */
  nowMs?: number;
  ttlSeconds?: number;
  rankingVersion?: number;
}

export interface DecodeOrganizationSearchCursorInput {
  cursor: string;
  expectedIntentHash: string;
  hmacSecret: string;
  nowMs?: number;
  expectedRankingVersion?: number;
}

/**
 * Rounds a coordinate for intent hashing (5 decimal places ≈ 1.1 m).
 */
export function roundSearchCoordinate(value: number): number {
  const factor = 10 ** ORGANIZATION_SEARCH_COORDINATE_DECIMAL_PLACES;
  return Math.round(value * factor) / factor;
}

/**
 * Builds the stable intent hash from parsed intent + rounded coordinates.
 * Must use the same normalization as {@link parseOrganizationSearchQuery}.
 */
export function hashOrganizationSearchIntent(
  input: OrganizationSearchIntentHashInput,
): string {
  const payload = canonicalizeIntentForHash(input);
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function encodeOrganizationSearchCursor(
  input: EncodeOrganizationSearchCursorInput,
): string {
  assertSecret(input.hmacSecret);

  const nowMs = input.nowMs ?? Date.now();
  const ttlSeconds = input.ttlSeconds ?? ORGANIZATION_SEARCH_CURSOR_TTL_SECONDS;
  const version = input.rankingVersion ?? ORGANIZATION_SEARCH_RANKING_VERSION;

  const payload: OrganizationSearchCursorPayload = {
    v: version,
    intentHash: input.intentHash,
    rankScore: input.rankScore,
    organizationId: input.organizationId,
    exp: Math.floor(nowMs / 1000) + ttlSeconds,
  };

  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const signature = signCursorBody(body, input.hmacSecret);
  return `${body}.${signature}`;
}

/**
 * Validates signature first, then expiry, version, and intent hash.
 * Never trusts payload fields before a successful signature check.
 */
export function decodeOrganizationSearchCursor(
  input: DecodeOrganizationSearchCursorInput,
): OrganizationSearchCursorPayload {
  assertSecret(input.hmacSecret);

  const parts = input.cursor.split('.');
  if (parts.length !== 2 || parts[0].length === 0 || parts[1].length === 0) {
    throw invalidCursor();
  }

  const [body, signature] = parts;
  const expectedSignature = signCursorBody(body, input.hmacSecret);

  if (!safeEqualUtf8(signature, expectedSignature)) {
    throw invalidCursor();
  }

  let payload: OrganizationSearchCursorPayload;
  try {
    payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as OrganizationSearchCursorPayload;
  } catch {
    throw invalidCursor();
  }

  if (!isCursorPayloadShape(payload)) {
    throw invalidCursor();
  }

  const nowMs = input.nowMs ?? Date.now();
  if (payload.exp * 1000 <= nowMs) {
    throw invalidCursor();
  }

  const expectedVersion =
    input.expectedRankingVersion ?? ORGANIZATION_SEARCH_RANKING_VERSION;
  if (payload.v !== expectedVersion) {
    throw invalidCursor();
  }

  if (payload.intentHash !== input.expectedIntentHash) {
    throw invalidCursor();
  }

  return payload;
}

function canonicalizeIntentForHash(
  input: OrganizationSearchIntentHashInput,
): string {
  const intent = input.intent;
  const latitude =
    input.latitude === null || input.latitude === undefined
      ? null
      : roundSearchCoordinate(input.latitude);
  const longitude =
    input.longitude === null || input.longitude === undefined
      ? null
      : roundSearchCoordinate(input.longitude);

  // Fixed key order for stable hashing.
  const canonical = {
    capability: intent.capability,
    capabilityExplicit: intent.capabilityExplicit,
    city: intent.city,
    latitude,
    longitude,
    nameKeywords: intent.nameKeywords,
    nearbyIntent: intent.nearbyIntent,
    organizationTypes: [...intent.organizationTypes].sort(),
    rankingVersion: ORGANIZATION_SEARCH_RANKING_VERSION,
    state: intent.state,
  };

  return JSON.stringify(canonical);
}

function signCursorBody(body: string, hmacSecret: string): string {
  return createHmac('sha256', hmacSecret)
    .update(`${ORGANIZATION_SEARCH_CURSOR_HMAC_PURPOSE}:${body}`, 'utf8')
    .digest('base64url');
}

function assertSecret(secret: string): void {
  if (
    typeof secret !== 'string' ||
    secret.trim().length < ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH
  ) {
    throw new Error(
      `Search cursor HMAC secret must be at least ${ORGANIZATION_SEARCH_CURSOR_HMAC_SECRET_MIN_LENGTH} characters`,
    );
  }
}

function invalidCursor(): BadRequestException {
  return new BadRequestException(SEARCH_CURSOR_INVALID_MESSAGE);
}

function isCursorPayloadShape(
  value: unknown,
): value is OrganizationSearchCursorPayload {
  if (value === null || typeof value !== 'object') {
    return false;
  }

  const payload = value as Record<string, unknown>;
  return (
    typeof payload.v === 'number' &&
    Number.isInteger(payload.v) &&
    typeof payload.intentHash === 'string' &&
    payload.intentHash.length > 0 &&
    typeof payload.rankScore === 'number' &&
    Number.isFinite(payload.rankScore) &&
    typeof payload.organizationId === 'string' &&
    payload.organizationId.length > 0 &&
    typeof payload.exp === 'number' &&
    Number.isInteger(payload.exp)
  );
}

function safeEqualUtf8(left: string, right: string): boolean {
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

/** Exported for tests that need to inspect hash inputs without encoding. */
export function buildIntentHashCanonicalString(
  intent: OrganizationSearchIntent,
  latitude: number | null,
  longitude: number | null,
): string {
  return canonicalizeIntentForHash({ intent, latitude, longitude });
}
