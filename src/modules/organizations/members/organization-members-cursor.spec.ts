import { createHmac } from 'node:crypto';
import { ORGANIZATION_MEMBERS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';
import {
  ORGANIZATION_MEMBERS_CURSOR_HMAC_PURPOSE,
  ORGANIZATION_MEMBERS_CURSOR_VERSION,
} from '../../../constants/organization-members.constants';
import {
  decodeOrganizationMembersCursor,
  encodeOrganizationMembersCursor,
  hashOrganizationMembersCursorScope,
} from './organization-members-cursor';

const SECRET = 'test-only-search-cursor-hmac-secret!!';

describe('organization-members-cursor', () => {
  const nowMs = Date.parse('2026-06-15T12:00:00.000Z');
  const scope = {
    organizationId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    status: 'ACTIVE',
  };
  const validId = '11111111-1111-4111-8111-111111111111';

  it('round-trips a valid cursor', () => {
    const createdAt = new Date('2026-06-15T11:00:00.000Z');
    const cursor = encodeOrganizationMembersCursor({
      scope,
      createdAt,
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(
      decodeOrganizationMembersCursor({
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

  it('rejects a cursor for a different status scope', () => {
    const cursor = encodeOrganizationMembersCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeOrganizationMembersCursor({
        cursor,
        scope: { ...scope, status: 'ALL' },
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(ORGANIZATION_MEMBERS_CURSOR_INVALID_MESSAGE);
  });

  it('rejects a tampered signature', () => {
    const cursor = encodeOrganizationMembersCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });
    const [body] = cursor.split('.');
    const badSignature = createHmac('sha256', SECRET)
      .update(`${ORGANIZATION_MEMBERS_CURSOR_HMAC_PURPOSE}:tampered`, 'utf8')
      .digest('base64url');

    expect(() =>
      decodeOrganizationMembersCursor({
        cursor: `${body}.${badSignature}`,
        scope,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(ORGANIZATION_MEMBERS_CURSOR_INVALID_MESSAGE);
  });

  it('hashes scope with organization and status', () => {
    expect(hashOrganizationMembersCursorScope(scope)).toHaveLength(64);
    expect(hashOrganizationMembersCursorScope(scope)).not.toBe(
      hashOrganizationMembersCursorScope({ ...scope, status: 'INACTIVE' }),
    );
    expect(ORGANIZATION_MEMBERS_CURSOR_VERSION).toBe(1);
  });
});
