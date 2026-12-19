import { BadRequestException, type ArgumentMetadata } from '@nestjs/common';
import { createValidationPipe } from '../../../bootstrap/configure-app';
import { ADMIN_AUDIT_LOGS_DATE_RANGE_MESSAGE } from '../../../constants/messages.constants';
import { ListAdminAuditLogsQueryDto } from './list-admin-audit-logs-query.dto';

describe('ListAdminAuditLogsQueryDto', () => {
  const pipe = createValidationPipe();
  const metadata: ArgumentMetadata = {
    type: 'query',
    metatype: ListAdminAuditLogsQueryDto,
    data: '',
  };

  it('accepts an empty query', async () => {
    const value = (await pipe.transform(
      {},
      metadata,
    )) as ListAdminAuditLogsQueryDto;

    expect(value).toEqual({});
  });

  it('accepts valid filters and pagination', async () => {
    const value = (await pipe.transform(
      {
        action: 'USER_SUSPENDED',
        resourceType: 'USER',
        resourceId: '11111111-1111-4111-8111-111111111111',
        actorUserId: '99999999-9999-4999-8999-999999999999',
        createdFrom: '2026-12-01T00:00:00.000Z',
        createdTo: '2026-12-18T23:59:59.999Z',
        limit: '20',
        cursor: 'cursor-token',
      },
      metadata,
    )) as ListAdminAuditLogsQueryDto;

    expect(value).toMatchObject({
      action: 'USER_SUSPENDED',
      resourceType: 'USER',
      resourceId: '11111111-1111-4111-8111-111111111111',
      actorUserId: '99999999-9999-4999-8999-999999999999',
      createdFrom: '2026-12-01T00:00:00.000Z',
      createdTo: '2026-12-18T23:59:59.999Z',
      limit: 20,
      cursor: 'cursor-token',
    });
  });

  it('treats empty strings as omitted filters', async () => {
    const value = (await pipe.transform(
      {
        action: '  ',
        resourceType: '',
        resourceId: '',
        actorUserId: ' ',
        createdFrom: '',
        createdTo: '',
        limit: '',
        cursor: '  ',
      },
      metadata,
    )) as ListAdminAuditLogsQueryDto;

    expect(value.action).toBeUndefined();
    expect(value.resourceType).toBeUndefined();
    expect(value.resourceId).toBeUndefined();
    expect(value.actorUserId).toBeUndefined();
    expect(value.createdFrom).toBeUndefined();
    expect(value.createdTo).toBeUndefined();
    expect(value.limit).toBeUndefined();
    expect(value.cursor).toBeUndefined();
  });

  it('rejects invalid enum, UUID, date, and limit values', async () => {
    await expect(
      pipe.transform({ action: 'NOT_AN_ACTION' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ resourceType: 'HOUSEHOLD' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ resourceId: 'not-a-uuid' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ actorUserId: 'not-a-uuid' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ createdFrom: 'yesterday' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ createdTo: '2026-12-18' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ limit: '0' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ limit: '51' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects createdFrom after createdTo', async () => {
    await expect(
      pipe.transform(
        {
          createdFrom: '2026-12-18T10:00:00.000Z',
          createdTo: '2026-12-01T10:00:00.000Z',
        },
        metadata,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    try {
      await pipe.transform(
        {
          createdFrom: '2026-12-18T10:00:00.000Z',
          createdTo: '2026-12-01T10:00:00.000Z',
        },
        metadata,
      );
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(BadRequestException);
      const response = (error as BadRequestException).getResponse() as {
        message: string | string[];
      };
      expect(JSON.stringify(response)).toContain(
        ADMIN_AUDIT_LOGS_DATE_RANGE_MESSAGE,
      );
    }
  });

  it('rejects unknown query parameters', async () => {
    await expect(
      pipe.transform(
        { organizationId: '11111111-1111-4111-8111-111111111111' },
        metadata,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(pipe.transform({ q: 'ada' }, metadata)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
