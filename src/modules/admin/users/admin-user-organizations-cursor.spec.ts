import { createHmac } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  ADMIN_USER_ORGANIZATIONS_CURSOR_HMAC_PURPOSE,
  ADMIN_USER_ORGANIZATIONS_CURSOR_TTL_SECONDS,
  ADMIN_USER_ORGANIZATIONS_CURSOR_VERSION,
} from '../../../constants/admin-users.constants';
import { ADMIN_USER_ORGANIZATIONS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';
import {
  decodeAdminUserOrganizationsCursor,
  encodeAdminUserOrganizationsCursor,
  hashAdminUserOrganizationsCursorScope,
} from './admin-user-organizations-cursor';

const SECRET = 'test-only-search-cursor-hmac-secret!!';
const OTHER_SECRET = 'different-search-cursor-hmac-secret!';

describe('admin-user-organizations-cursor', () => {
  const nowMs = Date.parse('2026-06-15T12:00:00.000Z');
  const scope = { userId: '11111111-1111-4111-8111-111111111111' };
  const validId = '33333333-3333-4333-8333-333333333333';

  it('round-trips a valid cursor', () => {
    const createdAt = new Date('2026-06-15T11:00:00.000Z');
    const cursor = encodeAdminUserOrganizationsCursor({
      scope,
      createdAt,
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(
      decodeAdminUserOrganizationsCursor({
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
    const cursor = encodeAdminUserOrganizationsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });
    const [body] = cursor.split('.');
    const badSignature = createHmac('sha256', SECRET)
      .update(
        `${ADMIN_USER_ORGANIZATIONS_CURSOR_HMAC_PURPOSE}:tampered`,
        'utf8',
      )
      .digest('base64url');

    expect(() =>
      decodeAdminUserOrganizationsCursor({
        cursor: `${body}.${badSignature}`,
        scope,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects a cursor signed with a different secret', () => {
    const cursor = encodeAdminUserOrganizationsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminUserOrganizationsCursor({
        cursor,
        scope,
        hmacSecret: OTHER_SECRET,
        nowMs,
      }),
    ).toThrow(ADMIN_USER_ORGANIZATIONS_CURSOR_INVALID_MESSAGE);
  });

  it('rejects an expired cursor', () => {
    const cursor = encodeAdminUserOrganizationsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminUserOrganizationsCursor({
        cursor,
        scope,
        hmacSecret: SECRET,
        nowMs: nowMs + (ADMIN_USER_ORGANIZATIONS_CURSOR_TTL_SECONDS + 1) * 1000,
      }),
    ).toThrow(ADMIN_USER_ORGANIZATIONS_CURSOR_INVALID_MESSAGE);
  });

  it('rejects a cursor from a different user scope', () => {
    const cursor = encodeAdminUserOrganizationsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminUserOrganizationsCursor({
        cursor,
        scope: { userId: '11111111-1111-4111-8111-111111111199' },
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(ADMIN_USER_ORGANIZATIONS_CURSOR_INVALID_MESSAGE);
  });

  it('hashes scope deterministically and embeds version', () => {
    expect(hashAdminUserOrganizationsCursorScope(scope)).toEqual(
      hashAdminUserOrganizationsCursorScope({ ...scope }),
    );
    expect(ADMIN_USER_ORGANIZATIONS_CURSOR_VERSION).toBe(1);
  });
});
