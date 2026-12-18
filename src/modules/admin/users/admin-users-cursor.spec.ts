import { createHmac } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  ADMIN_USERS_CURSOR_HMAC_PURPOSE,
  ADMIN_USERS_CURSOR_TTL_SECONDS,
  ADMIN_USERS_CURSOR_VERSION,
} from '../../../constants/admin-users.constants';
import { ADMIN_USERS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';
import {
  decodeAdminUsersCursor,
  encodeAdminUsersCursor,
  hashAdminUsersCursorScope,
} from './admin-users-cursor';

const SECRET = 'test-only-search-cursor-hmac-secret!!';
const OTHER_SECRET = 'different-search-cursor-hmac-secret!';

describe('admin-users-cursor', () => {
  const nowMs = Date.parse('2026-06-15T12:00:00.000Z');
  const scope = { q: 'ada', status: 'ACTIVE' };
  const validId = '11111111-1111-4111-8111-111111111111';

  it('round-trips a valid cursor', () => {
    const createdAt = new Date('2026-06-15T11:00:00.000Z');
    const cursor = encodeAdminUsersCursor({
      scope,
      createdAt,
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(
      decodeAdminUsersCursor({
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
    const cursor = encodeAdminUsersCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });
    const [body] = cursor.split('.');
    const badSignature = createHmac('sha256', SECRET)
      .update(`${ADMIN_USERS_CURSOR_HMAC_PURPOSE}:tampered`, 'utf8')
      .digest('base64url');

    expect(() =>
      decodeAdminUsersCursor({
        cursor: `${body}.${badSignature}`,
        scope,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects a cursor signed with a different secret', () => {
    const cursor = encodeAdminUsersCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminUsersCursor({
        cursor,
        scope,
        hmacSecret: OTHER_SECRET,
        nowMs,
      }),
    ).toThrow(ADMIN_USERS_CURSOR_INVALID_MESSAGE);
  });

  it('rejects an expired cursor', () => {
    const cursor = encodeAdminUsersCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminUsersCursor({
        cursor,
        scope,
        hmacSecret: SECRET,
        nowMs: nowMs + (ADMIN_USERS_CURSOR_TTL_SECONDS + 1) * 1000,
      }),
    ).toThrow(ADMIN_USERS_CURSOR_INVALID_MESSAGE);
  });

  it('rejects a cursor from a different filter scope', () => {
    const cursor = encodeAdminUsersCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminUsersCursor({
        cursor,
        scope: { q: 'ada', status: 'SUSPENDED' },
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(ADMIN_USERS_CURSOR_INVALID_MESSAGE);
  });

  it('hashes scope with q and status', () => {
    expect(hashAdminUsersCursorScope({ q: null, status: null })).toHaveLength(
      64,
    );
    expect(hashAdminUsersCursorScope({ q: 'a', status: null })).not.toBe(
      hashAdminUsersCursorScope({ q: null, status: 'ACTIVE' }),
    );
    expect(ADMIN_USERS_CURSOR_VERSION).toBe(1);
  });
});
