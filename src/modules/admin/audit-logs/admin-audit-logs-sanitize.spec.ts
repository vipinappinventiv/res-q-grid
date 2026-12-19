import {
  sanitizeAuditMetadata,
  sanitizeAuditState,
} from './admin-audit-logs-sanitize';

describe('admin-audit-logs-sanitize', () => {
  it('keeps known safe snapshot fields', () => {
    expect(
      sanitizeAuditState({
        status: 'SUSPENDED',
        role: 'MEMBER',
        assignedRole: 'MANAGER',
        approvedAt: '2026-12-18T10:00:00.000Z',
        approvedByUserId: '99999999-9999-4999-8999-999999999999',
      }),
    ).toEqual({
      status: 'SUSPENDED',
      role: 'MEMBER',
      assignedRole: 'MANAGER',
      approvedAt: '2026-12-18T10:00:00.000Z',
      approvedByUserId: '99999999-9999-4999-8999-999999999999',
    });
  });

  it('drops unknown and sensitive snapshot keys', () => {
    expect(
      sanitizeAuditState({
        status: 'ACTIVE',
        passwordHash: 'should-never-leak',
        otp: '123456',
        sessionToken: 'secret-token',
        nested: { status: 'ACTIVE' },
      }),
    ).toEqual({ status: 'ACTIVE' });
  });

  it('keeps organizationId metadata and drops other keys', () => {
    expect(
      sanitizeAuditMetadata({
        organizationId: '22222222-2222-4222-8222-222222222222',
        passwordHash: 'should-never-leak',
        sessionsRevoked: true,
      }),
    ).toEqual({
      organizationId: '22222222-2222-4222-8222-222222222222',
    });
  });

  it('returns null for null snapshots', () => {
    expect(sanitizeAuditState(null)).toBeNull();
    expect(sanitizeAuditMetadata(undefined)).toBeNull();
  });
});
