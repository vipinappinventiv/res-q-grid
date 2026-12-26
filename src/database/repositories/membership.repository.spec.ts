import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { DatabaseTransaction } from '../database.service';
import { memberships } from '../schema';
import {
  MembershipRepository,
  type ActiveMembershipRecord,
} from './membership.repository';

const USER_ID = '4b000000-0000-4000-8000-000000000001';
const ORGANIZATION_ID = '4b000000-0000-4000-8000-000000000002';

const membership: ActiveMembershipRecord = {
  id: '4b000000-0000-4000-8000-000000000003',
  userId: USER_ID,
  organizationId: ORGANIZATION_ID,
  role: 'ADMIN',
};

function mockExecutor(rows: ActiveMembershipRecord[]) {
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

function whereQuery(where: jest.Mock) {
  const [condition] = where.mock.calls[0] as [SQL];
  return new PgDialect().sqlToQuery(condition);
}

describe('MembershipRepository', () => {
  const repository = new MembershipRepository();

  describe('findActive', () => {
    it('reads the ACTIVE membership of the user in the organization without locking', async () => {
      const mock = mockExecutor([membership]);

      await expect(
        repository.findActive(mock.executor, USER_ID, ORGANIZATION_ID),
      ).resolves.toEqual(membership);

      expect(mock.from).toHaveBeenCalledWith(memberships);
      const { sql, params } = whereQuery(mock.where);
      expect(sql).toContain('"user_id"');
      expect(sql).toContain('"organization_id"');
      expect(sql).toContain('"status"');
      expect(params).toEqual([USER_ID, ORGANIZATION_ID, 'ACTIVE']);
      expect(mock.limit).toHaveBeenCalledWith(1);
      expect(mock.forUpdate).not.toHaveBeenCalled();
    });

    it('selects only the shared membership record columns', async () => {
      const mock = mockExecutor([membership]);

      await repository.findActive(mock.executor, USER_ID, ORGANIZATION_ID);

      const [columns] = mock.select.mock.calls[0] as [object];
      expect(Object.keys(columns)).toEqual([
        'id',
        'userId',
        'organizationId',
        'role',
      ]);
    });

    it('returns undefined when there is no ACTIVE membership', async () => {
      const mock = mockExecutor([]);

      await expect(
        repository.findActive(mock.executor, USER_ID, ORGANIZATION_ID),
      ).resolves.toBeUndefined();
    });
  });

  describe('lockActive', () => {
    it('locks the ACTIVE membership row with FOR UPDATE', async () => {
      const mock = mockExecutor([membership]);

      await expect(
        repository.lockActive(mock.executor, USER_ID, ORGANIZATION_ID),
      ).resolves.toEqual(membership);

      expect(whereQuery(mock.where).params).toEqual([
        USER_ID,
        ORGANIZATION_ID,
        'ACTIVE',
      ]);
      expect(mock.limit).toHaveBeenCalledWith(1);
      expect(mock.forUpdate).toHaveBeenCalledWith('update');
    });

    it('returns undefined when there is no ACTIVE membership', async () => {
      const mock = mockExecutor([]);

      await expect(
        repository.lockActive(mock.executor, USER_ID, ORGANIZATION_ID),
      ).resolves.toBeUndefined();
    });
  });
});
