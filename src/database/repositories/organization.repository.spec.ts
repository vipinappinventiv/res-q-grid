import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { DatabaseTransaction } from '../database.service';
import { organizations } from '../schema';
import {
  OrganizationRepository,
  type OrganizationRecord,
} from './organization.repository';

const ORGANIZATION_ID = '4a000000-0000-4000-8000-000000000001';

const organization: OrganizationRecord = {
  id: ORGANIZATION_ID,
  name: 'ABC Restaurant',
  type: 'RESTAURANT',
  capability: 'DONATE',
  status: 'ACTIVE',
  approvedAt: null,
};

function mockExecutor(rows: OrganizationRecord[]) {
  const forUpdate = jest.fn().mockResolvedValue(rows);
  const limit = jest
    .fn()
    .mockReturnValue(Object.assign(Promise.resolve(rows), { for: forUpdate }));
  const where = jest.fn().mockReturnValue({ limit });
  const from = jest.fn().mockReturnValue({ where });
  const select = jest.fn().mockReturnValue({ from });
  return {
    executor: { select } as unknown as DatabaseTransaction,
    select,
    from,
    where,
    limit,
    forUpdate,
  };
}

function whereParams(where: jest.Mock): unknown[] {
  const [condition] = where.mock.calls[0] as [SQL];
  return new PgDialect().sqlToQuery(condition).params;
}

describe('OrganizationRepository', () => {
  const repository = new OrganizationRepository();

  describe('findById', () => {
    it('reads one organization by id on the given executor without locking', async () => {
      const mock = mockExecutor([organization]);

      await expect(
        repository.findById(mock.executor, ORGANIZATION_ID),
      ).resolves.toEqual(organization);

      expect(mock.from).toHaveBeenCalledWith(organizations);
      expect(whereParams(mock.where)).toEqual([ORGANIZATION_ID]);
      expect(mock.limit).toHaveBeenCalledWith(1);
      expect(mock.forUpdate).not.toHaveBeenCalled();
    });

    it('selects only the shared organization record columns', async () => {
      const mock = mockExecutor([organization]);

      await repository.findById(mock.executor, ORGANIZATION_ID);

      const [columns] = mock.select.mock.calls[0] as [object];
      expect(Object.keys(columns)).toEqual([
        'id',
        'name',
        'type',
        'capability',
        'status',
        'approvedAt',
      ]);
    });

    it('returns undefined when the organization does not exist', async () => {
      const mock = mockExecutor([]);

      await expect(
        repository.findById(mock.executor, ORGANIZATION_ID),
      ).resolves.toBeUndefined();
    });
  });

  describe('lockById', () => {
    it('locks the organization row with FOR UPDATE', async () => {
      const mock = mockExecutor([organization]);

      await expect(
        repository.lockById(mock.executor, ORGANIZATION_ID),
      ).resolves.toEqual(organization);

      expect(whereParams(mock.where)).toEqual([ORGANIZATION_ID]);
      expect(mock.limit).toHaveBeenCalledWith(1);
      expect(mock.forUpdate).toHaveBeenCalledWith('update');
    });

    it('returns undefined when the organization does not exist', async () => {
      const mock = mockExecutor([]);

      await expect(
        repository.lockById(mock.executor, ORGANIZATION_ID),
      ).resolves.toBeUndefined();
    });
  });
});
