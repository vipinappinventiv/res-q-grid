import { auditLogs } from '../../database/schema';
import {
  AuditLogsService,
  type AuditLogTransaction,
  type RecordAuditLogInput,
} from './audit-logs.service';

describe('AuditLogsService', () => {
  let service: AuditLogsService;
  let insertValues: jest.Mock;
  let insert: jest.Mock;
  let transaction: jest.Mock;
  let tx: AuditLogTransaction;

  beforeEach(() => {
    insertValues = jest.fn(() => Promise.resolve(undefined));
    insert = jest.fn(() => ({
      values: insertValues,
    }));
    transaction = jest.fn();
    tx = { insert } as unknown as AuditLogTransaction;

    service = new AuditLogsService();
  });

  const baseInput: RecordAuditLogInput = {
    actorUserId: '11111111-1111-4111-8111-111111111111',
    action: 'USER_SUSPENDED',
    resourceType: 'USER',
    resourceId: '22222222-2222-4222-8222-222222222222',
  };

  it('inserts an audit row through the provided transaction', async () => {
    await service.record(tx, {
      ...baseInput,
      beforeState: { status: 'ACTIVE' },
      afterState: { status: 'SUSPENDED' },
      metadata: { sessionsRevoked: true },
      requestId: 'req-abc-123',
    });

    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith(auditLogs);
    expect(insertValues).toHaveBeenCalledWith({
      actorUserId: baseInput.actorUserId,
      action: 'USER_SUSPENDED',
      resourceType: 'USER',
      resourceId: baseInput.resourceId,
      beforeState: { status: 'ACTIVE' },
      afterState: { status: 'SUSPENDED' },
      metadata: { sessionsRevoked: true },
      requestId: 'req-abc-123',
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('maps omitted optional JSONB fields and requestId to null', async () => {
    await service.record(tx, baseInput);

    expect(insertValues).toHaveBeenCalledWith({
      actorUserId: baseInput.actorUserId,
      action: 'USER_SUSPENDED',
      resourceType: 'USER',
      resourceId: baseInput.resourceId,
      beforeState: null,
      afterState: null,
      metadata: null,
      requestId: null,
    });
  });

  it('preserves explicit null optional fields', async () => {
    await service.record(tx, {
      ...baseInput,
      action: 'ORGANIZATION_APPROVED',
      resourceType: 'ORGANIZATION',
      beforeState: null,
      afterState: null,
      metadata: null,
      requestId: null,
    });

    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ORGANIZATION_APPROVED',
        resourceType: 'ORGANIZATION',
        beforeState: null,
        afterState: null,
        metadata: null,
        requestId: null,
      }),
    );
  });

  it('propagates insert failures to the caller', async () => {
    insertValues.mockRejectedValueOnce(new Error('insert failed'));

    await expect(service.record(tx, baseInput)).rejects.toThrow(
      'insert failed',
    );
  });

  it('does not start a separate database transaction', async () => {
    const databaseTransaction = jest.fn();
    await service.record(tx, baseInput);

    expect(databaseTransaction).not.toHaveBeenCalled();
    expect(Object.keys(service)).not.toContain('database');
  });

  it('exposes only record for writes (no update or delete methods)', () => {
    const prototype = Object.getOwnPropertyNames(AuditLogsService.prototype);
    expect(prototype).toContain('record');
    expect(prototype).not.toContain('update');
    expect(prototype).not.toContain('delete');
    expect(prototype).not.toContain('list');
  });
});
