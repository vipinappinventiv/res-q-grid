import { createHmac } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  ADMIN_ORGANIZATIONS_CURSOR_HMAC_PURPOSE,
  ADMIN_ORGANIZATIONS_CURSOR_TTL_SECONDS,
  ADMIN_ORGANIZATIONS_CURSOR_VERSION,
} from '../../../constants/admin-organizations.constants';
import { ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';
import {
  decodeAdminOrganizationsCursor,
  encodeAdminOrganizationsCursor,
  hashAdminOrganizationsCursorScope,
} from './admin-organizations-cursor';

const SECRET = 'test-only-search-cursor-hmac-secret!!';
const OTHER_SECRET = 'different-search-cursor-hmac-secret!';

describe('admin-organizations-cursor', () => {
  const nowMs = Date.parse('2026-06-15T12:00:00.000Z');
  const scope = {
    q: 'restaurant',
    type: 'RESTAURANT',
    capability: 'DONATE',
    status: 'PENDING_VERIFICATION',
  };
  const validId = '22222222-2222-4222-8222-222222222222';

  it('round-trips a valid cursor', () => {
    const createdAt = new Date('2026-06-15T11:00:00.000Z');
    const cursor = encodeAdminOrganizationsCursor({
      scope,
      createdAt,
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(
      decodeAdminOrganizationsCursor({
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
    const cursor = encodeAdminOrganizationsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });
    const [body] = cursor.split('.');
    const badSignature = createHmac('sha256', SECRET)
      .update(`${ADMIN_ORGANIZATIONS_CURSOR_HMAC_PURPOSE}:tampered`, 'utf8')
      .digest('base64url');

    expect(() =>
      decodeAdminOrganizationsCursor({
        cursor: `${body}.${badSignature}`,
        scope,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects a cursor signed with a different secret', () => {
    const cursor = encodeAdminOrganizationsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminOrganizationsCursor({
        cursor,
        scope,
        hmacSecret: OTHER_SECRET,
        nowMs,
      }),
    ).toThrow(ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE);
  });

  it('rejects an expired cursor', () => {
    const cursor = encodeAdminOrganizationsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminOrganizationsCursor({
        cursor,
        scope,
        hmacSecret: SECRET,
        nowMs: nowMs + (ADMIN_ORGANIZATIONS_CURSOR_TTL_SECONDS + 1) * 1000,
      }),
    ).toThrow(ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE);
  });

  it('rejects a cursor from a different filter scope', () => {
    const cursor = encodeAdminOrganizationsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminOrganizationsCursor({
        cursor,
        scope: { ...scope, status: 'ACTIVE' },
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE);
  });

  it('hashes scope deterministically and embeds version', () => {
    expect(hashAdminOrganizationsCursorScope(scope)).toEqual(
      hashAdminOrganizationsCursorScope({ ...scope }),
    );
    expect(ADMIN_ORGANIZATIONS_CURSOR_VERSION).toBe(1);
  });
});
