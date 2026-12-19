import { createHmac } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  ADMIN_AUDIT_LOGS_CURSOR_HMAC_PURPOSE,
  ADMIN_AUDIT_LOGS_CURSOR_TTL_SECONDS,
  ADMIN_AUDIT_LOGS_CURSOR_VERSION,
} from '../../../constants/admin-audit-logs.constants';
import { ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE } from '../../../constants/messages.constants';
import {
  decodeAdminAuditLogsCursor,
  encodeAdminAuditLogsCursor,
  hashAdminAuditLogsCursorScope,
} from './admin-audit-logs-cursor';

const SECRET = 'test-only-search-cursor-hmac-secret!!';
const OTHER_SECRET = 'different-search-cursor-hmac-secret!';

describe('admin-audit-logs-cursor', () => {
  const nowMs = Date.parse('2026-06-15T12:00:00.000Z');
  const scope = {
    action: 'USER_SUSPENDED',
    resourceType: 'USER',
    resourceId: null,
    actorUserId: '99999999-9999-4999-8999-999999999999',
    createdFrom: '2026-12-01T00:00:00.000Z',
    createdTo: null,
  };
  const validId = '11111111-1111-4111-8111-111111111111';

  it('round-trips a valid cursor', () => {
    const createdAt = new Date('2026-06-15T11:00:00.000Z');
    const cursor = encodeAdminAuditLogsCursor({
      scope,
      createdAt,
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(
      decodeAdminAuditLogsCursor({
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
    const cursor = encodeAdminAuditLogsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });
    const [body] = cursor.split('.');
    const badSignature = createHmac('sha256', SECRET)
      .update(`${ADMIN_AUDIT_LOGS_CURSOR_HMAC_PURPOSE}:tampered`, 'utf8')
      .digest('base64url');

    expect(() =>
      decodeAdminAuditLogsCursor({
        cursor: `${body}.${badSignature}`,
        scope,
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects a cursor signed with a different secret', () => {
    const cursor = encodeAdminAuditLogsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminAuditLogsCursor({
        cursor,
        scope,
        hmacSecret: OTHER_SECRET,
        nowMs,
      }),
    ).toThrow(ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE);
  });

  it('rejects an expired cursor', () => {
    const cursor = encodeAdminAuditLogsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminAuditLogsCursor({
        cursor,
        scope,
        hmacSecret: SECRET,
        nowMs: nowMs + (ADMIN_AUDIT_LOGS_CURSOR_TTL_SECONDS + 1) * 1000,
      }),
    ).toThrow(ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE);
  });

  it('rejects a cursor from a different filter scope', () => {
    const cursor = encodeAdminAuditLogsCursor({
      scope,
      createdAt: new Date('2026-06-15T11:00:00.000Z'),
      id: validId,
      hmacSecret: SECRET,
      nowMs,
    });

    expect(() =>
      decodeAdminAuditLogsCursor({
        cursor,
        scope: { ...scope, action: 'USER_REACTIVATED' },
        hmacSecret: SECRET,
        nowMs,
      }),
    ).toThrow(ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE);
  });

  it('hashes the full filter scope', () => {
    expect(
      hashAdminAuditLogsCursorScope({
        action: null,
        resourceType: null,
        resourceId: null,
        actorUserId: null,
        createdFrom: null,
        createdTo: null,
      }),
    ).toHaveLength(64);
    expect(
      hashAdminAuditLogsCursorScope({
        ...scope,
        action: 'USER_SUSPENDED',
      }),
    ).not.toBe(
      hashAdminAuditLogsCursorScope({
        ...scope,
        action: 'USER_REACTIVATED',
      }),
    );
    expect(ADMIN_AUDIT_LOGS_CURSOR_VERSION).toBe(1);
    expect(ADMIN_AUDIT_LOGS_CURSOR_HMAC_PURPOSE).toBe(
      'admin-audit-logs-cursor',
    );
  });
});
