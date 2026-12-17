import { BadRequestException } from '@nestjs/common';
import {
  ORGANIZATION_SEARCH_COORDINATE_DECIMAL_PLACES,
  ORGANIZATION_SEARCH_CURSOR_TTL_SECONDS,
  ORGANIZATION_SEARCH_RANKING_VERSION,
} from '../../../constants/organization-search.constants';
import { SEARCH_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';
import {
  decodeOrganizationSearchCursor,
  encodeOrganizationSearchCursor,
  hashOrganizationSearchIntent,
  roundSearchCoordinate,
} from './organization-search-cursor';
import { parseOrganizationSearchQuery } from './parse-organization-search-query';

const SECRET = 'test-only-search-cursor-hmac-secret!!';
const OTHER_SECRET = 'different-search-cursor-hmac-secret!';

describe('organization-search-cursor', () => {
  const nowMs = Date.parse('2026-06-15T12:00:00.000Z');
  const intent = parseOrganizationSearchQuery('NGO Noida');
  const intentHash = hashOrganizationSearchIntent({
    intent,
    latitude: 28.5355,
    longitude: 77.391,
  });

  it('round-trips encode and decode', () => {
    const cursor = encodeOrganizationSearchCursor({
      intentHash,
      rankScore: 1234.56789,
      organizationId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      hmacSecret: SECRET,
      nowMs,
    });

    const decoded = decodeOrganizationSearchCursor({
      cursor,
      expectedIntentHash: intentHash,
      hmacSecret: SECRET,
      nowMs: nowMs + 1_000,
    });

    expect(decoded).toEqual({
      v: ORGANIZATION_SEARCH_RANKING_VERSION,
      intentHash,
      rankScore: 1234.56789,
      organizationId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      exp: Math.floor(nowMs / 1000) + ORGANIZATION_SEARCH_CURSOR_TTL_SECONDS,
    });
  });

  it('rejects a tampered cursor payload', () => {
    const cursor = encodeOrganizationSearchCursor({
      intentHash,
      rankScore: 10,
      organizationId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      hmacSecret: SECRET,
      nowMs,
    });
    const [body, signature] = cursor.split('.');
    const tamperedBody = Buffer.from(
      JSON.stringify({
        v: ORGANIZATION_SEARCH_RANKING_VERSION,
        intentHash,
        rankScore: 9999,
        organizationId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
        exp: Math.floor(nowMs / 1000) + ORGANIZATION_SEARCH_CURSOR_TTL_SECONDS,
      }),
      'utf8',
    ).toString('base64url');

    expect(() =>
      decodeOrganizationSearchCursor({
        cursor: `${tamperedBody}.${signature}`,
        expectedIntentHash: intentHash,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      decodeOrganizationSearchCursor({
        cursor: `${body}.${signature.slice(0, -2)}aa`,
        expectedIntentHash: intentHash,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(SEARCH_CURSOR_INVALID_MESSAGE);

    expect(() =>
      decodeOrganizationSearchCursor({
        cursor,
        expectedIntentHash: intentHash,
        hmacSecret: OTHER_SECRET,
        nowMs,
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects an expired cursor', () => {
    const cursor = encodeOrganizationSearchCursor({
      intentHash,
      rankScore: 10,
      organizationId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      hmacSecret: SECRET,
      nowMs,
      ttlSeconds: 60,
    });

    expect(() =>
      decodeOrganizationSearchCursor({
        cursor,
        expectedIntentHash: intentHash,
        hmacSecret: SECRET,
        nowMs: nowMs + 61_000,
      }),
    ).toThrow(SEARCH_CURSOR_INVALID_MESSAGE);
  });

  it('rejects a ranking-version mismatch', () => {
    const cursor = encodeOrganizationSearchCursor({
      intentHash,
      rankScore: 10,
      organizationId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      hmacSecret: SECRET,
      nowMs,
      rankingVersion: ORGANIZATION_SEARCH_RANKING_VERSION + 1,
    });

    expect(() =>
      decodeOrganizationSearchCursor({
        cursor,
        expectedIntentHash: intentHash,
        hmacSecret: SECRET,
        nowMs,
        expectedRankingVersion: ORGANIZATION_SEARCH_RANKING_VERSION,
      }),
    ).toThrow(SEARCH_CURSOR_INVALID_MESSAGE);
  });

  it('rejects an intent hash mismatch', () => {
    const cursor = encodeOrganizationSearchCursor({
      intentHash,
      rankScore: 10,
      organizationId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      hmacSecret: SECRET,
      nowMs,
    });
    const otherHash = hashOrganizationSearchIntent({
      intent: parseOrganizationSearchQuery('Hotel Delhi'),
      latitude: 28.5355,
      longitude: 77.391,
    });

    expect(() =>
      decodeOrganizationSearchCursor({
        cursor,
        expectedIntentHash: otherHash,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(SEARCH_CURSOR_INVALID_MESSAGE);
  });

  it('rounds coordinates consistently for intent hashing', () => {
    expect(ORGANIZATION_SEARCH_COORDINATE_DECIMAL_PLACES).toBe(5);
    expect(roundSearchCoordinate(28.53551234)).toBe(28.53551);
    expect(roundSearchCoordinate(77.39100999)).toBe(77.39101);

    const hashA = hashOrganizationSearchIntent({
      intent,
      latitude: 28.53551234,
      longitude: 77.39100999,
    });
    const hashB = hashOrganizationSearchIntent({
      intent,
      latitude: 28.53551,
      longitude: 77.39101,
    });

    expect(hashA).toBe(hashB);
  });

  it('changes intent hash when query intent changes', () => {
    const left = hashOrganizationSearchIntent({
      intent: parseOrganizationSearchQuery('NGO'),
      latitude: null,
      longitude: null,
    });
    const right = hashOrganizationSearchIntent({
      intent: parseOrganizationSearchQuery('Hotel'),
      latitude: null,
      longitude: null,
    });

    expect(left).not.toBe(right);
  });

  it('rejects secrets shorter than the configured minimum', () => {
    expect(() =>
      encodeOrganizationSearchCursor({
        intentHash,
        rankScore: 1,
        organizationId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
        hmacSecret: 'too-short',
        nowMs,
      }),
    ).toThrow(/at least 32 characters/);
  });

  it('changes intent hash when nearbyIntent differs', () => {
    const withNearby = hashOrganizationSearchIntent({
      intent: parseOrganizationSearchQuery('Hotel near me'),
      latitude: 19.076,
      longitude: 72.8777,
    });
    const withoutNearby = hashOrganizationSearchIntent({
      intent: parseOrganizationSearchQuery('Hotel'),
      latitude: 19.076,
      longitude: 72.8777,
    });

    expect(withNearby).not.toBe(withoutNearby);
    expect(parseOrganizationSearchQuery('Hotel near me').nearbyIntent).toBe(
      true,
    );
    expect(parseOrganizationSearchQuery('Hotel').nearbyIntent).toBe(false);
  });

  it('rejects a cursor minted for a different nearbyIntent', () => {
    const hotelNearbyHash = hashOrganizationSearchIntent({
      intent: parseOrganizationSearchQuery('Hotel near me'),
      latitude: 19.076,
      longitude: 72.8777,
    });
    const cursor = encodeOrganizationSearchCursor({
      intentHash: hotelNearbyHash,
      rankScore: 10,
      organizationId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      hmacSecret: SECRET,
      nowMs,
    });
    const hotelOnlyHash = hashOrganizationSearchIntent({
      intent: parseOrganizationSearchQuery('Hotel'),
      latitude: 19.076,
      longitude: 72.8777,
    });

    expect(() =>
      decodeOrganizationSearchCursor({
        cursor,
        expectedIntentHash: hotelOnlyHash,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(SEARCH_CURSOR_INVALID_MESSAGE);
  });
});
