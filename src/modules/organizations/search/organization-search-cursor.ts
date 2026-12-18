import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  decodeSignedCursorPayload,
  encodeSignedCursor,
  isCursorExpired,
} from '../../../common/cursor/signed-cursor';
import {
  ORGANIZATION_SEARCH_COORDINATE_DECIMAL_PLACES,
  ORGANIZATION_SEARCH_CURSOR_HMAC_PURPOSE,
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

  return encodeSignedCursor({
    purpose: ORGANIZATION_SEARCH_CURSOR_HMAC_PURPOSE,
    payload,
    hmacSecret: input.hmacSecret,
  });
}

/**
 * Validates signature first, then expiry, version, and intent hash.
 * Never trusts payload fields before a successful signature check.
 */
export function decodeOrganizationSearchCursor(
  input: DecodeOrganizationSearchCursorInput,
): OrganizationSearchCursorPayload {
  const decoded = decodeSignedCursorPayload({
    cursor: input.cursor,
    purpose: ORGANIZATION_SEARCH_CURSOR_HMAC_PURPOSE,
    hmacSecret: input.hmacSecret,
  });
  if (!decoded.ok) {
    throw invalidCursor();
  }

  if (!isCursorPayloadShape(decoded.payload)) {
    throw invalidCursor();
  }

  const nowMs = input.nowMs ?? Date.now();
  if (isCursorExpired(decoded.payload.exp, nowMs)) {
    throw invalidCursor();
  }

  const expectedVersion =
    input.expectedRankingVersion ?? ORGANIZATION_SEARCH_RANKING_VERSION;
  if (decoded.payload.v !== expectedVersion) {
    throw invalidCursor();
  }

  if (decoded.payload.intentHash !== input.expectedIntentHash) {
    throw invalidCursor();
  }

  return decoded.payload;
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

/** Exported for tests that need to inspect hash inputs without encoding. */
export function buildIntentHashCanonicalString(
  intent: OrganizationSearchIntent,
  latitude: number | null,
  longitude: number | null,
): string {
  return canonicalizeIntentForHash({ intent, latitude, longitude });
}
