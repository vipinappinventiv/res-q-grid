import { createHmac } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { JOIN_REQUEST_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';
import {
  ORGANIZATION_JOIN_REQUEST_CURSOR_HMAC_PURPOSE,
  ORGANIZATION_JOIN_REQUEST_CURSOR_TTL_SECONDS,
  ORGANIZATION_JOIN_REQUEST_CURSOR_VERSION,
} from '../../../constants/organization-join-request.constants';
import {
  decodeJoinRequestCursor,
  encodeJoinRequestCursor,
  hashJoinRequestCursorScope,
} from './organization-join-request-cursor';

const SECRET = 'test-only-search-cursor-hmac-secret!!';
const OTHER_SECRET = 'different-search-cursor-hmac-secret!';

describe('organization-join-request-cursor', () => {
  const nowMs = Date.parse('2026-06-15T12:00:00.000Z');
  const scope = {
    kind: 'incoming' as const,
    organizationId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    status: 'PENDING',
  };
  const validId = '11111111-1111-4111-8111-111111111111';

  it('round-trips a valid cursor', () => {
    const createdAt = new Date('2026-06-15T11:00:00.000Z');
    const cursor = encodeJoinRequestCursor({
      scope,
      createdAt,
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(
      decodeJoinRequestCursor({
        cursor,
        scope,
        hmacSecret: SECRET,
        nowMs: nowMs + 1_000,
      }),
    ).toEqual({
      createdAt,
      id: validId,
    });
  });

  it('rejects a tampered signature', () => {
    const cursor = encodeJoinRequestCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });
    const [body] = cursor.split('.');
    const badSignature = createHmac('sha256', SECRET)
      .update(
        `${ORGANIZATION_JOIN_REQUEST_CURSOR_HMAC_PURPOSE}:tampered`,
        'utf8',
      )
      .digest('base64url');

    expect(() =>
      decodeJoinRequestCursor({
        cursor: `${body}.${badSignature}`,
        scope,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(JOIN_REQUEST_CURSOR_INVALID_MESSAGE);
  });

  it('rejects a cursor signed with the wrong secret', () => {
    const cursor = encodeJoinRequestCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeJoinRequestCursor({
        cursor,
        scope,
        hmacSecret: OTHER_SECRET,
        nowMs,
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects a cursor whose id is not a UUID', () => {
    const payload = {
      v: ORGANIZATION_JOIN_REQUEST_CURSOR_VERSION,
      scopeHash: hashJoinRequestCursorScope(scope),
      createdAt: '2026-06-15T11:00:00.000Z',
      id: 'not-a-uuid',
      exp:
        Math.floor(nowMs / 1000) + ORGANIZATION_JOIN_REQUEST_CURSOR_TTL_SECONDS,
    };
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString(
      'base64url',
    );
    const signature = createHmac('sha256', SECRET)
      .update(
        `${ORGANIZATION_JOIN_REQUEST_CURSOR_HMAC_PURPOSE}:${body}`,
        'utf8',
      )
      .digest('base64url');

    expect(() =>
      decodeJoinRequestCursor({
        cursor: `${body}.${signature}`,
        scope,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(JOIN_REQUEST_CURSOR_INVALID_MESSAGE);
  });

  it('rejects expired cursors', () => {
    const cursor = encodeJoinRequestCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeJoinRequestCursor({
        cursor,
        scope,
        hmacSecret: SECRET,
        nowMs: nowMs + ORGANIZATION_JOIN_REQUEST_CURSOR_TTL_SECONDS * 1000 + 1,
      }),
    ).toThrow(JOIN_REQUEST_CURSOR_INVALID_MESSAGE);
  });

  it('rejects cursors from a different list scope', () => {
    const cursor = encodeJoinRequestCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeJoinRequestCursor({
        cursor,
        scope: { ...scope, status: null },
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(JOIN_REQUEST_CURSOR_INVALID_MESSAGE);
  });

  it('rejects an invalid payload body', () => {
    const body = Buffer.from('{not-json', 'utf8').toString('base64url');
    const signature = createHmac('sha256', SECRET)
      .update(
        `${ORGANIZATION_JOIN_REQUEST_CURSOR_HMAC_PURPOSE}:${body}`,
        'utf8',
      )
      .digest('base64url');

    expect(() =>
      decodeJoinRequestCursor({
        cursor: `${body}.${signature}`,
        scope,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(JOIN_REQUEST_CURSOR_INVALID_MESSAGE);
  });

  it('hashes incoming and mine scopes differently', () => {
    expect(
      hashJoinRequestCursorScope({
        kind: 'incoming',
        organizationId: 'org-1',
        status: null,
      }),
    ).not.toEqual(
      hashJoinRequestCursorScope({
        kind: 'mine',
        userId: 'user-1',
        status: null,
      }),
    );
  });
});
