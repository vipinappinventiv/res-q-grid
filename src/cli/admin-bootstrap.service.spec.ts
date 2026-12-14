import { sql } from 'drizzle-orm';
import * as passwordModule from '../common/password/password';
import {
  SUPER_ADMIN_ALREADY_EXISTS_MESSAGE,
  SUPER_ADMIN_BOOTSTRAP_LOCK_CLASS_ID,
  SUPER_ADMIN_BOOTSTRAP_LOCK_OBJECT_ID,
  SUPER_ADMIN_EMAIL_TAKEN_MESSAGE,
  SUPER_ADMIN_UNIQUE_VIOLATION_MESSAGE,
} from '../constants/admin-bootstrap.constants';
import { DatabaseService } from '../database/database.service';
import {
  AdminBootstrapAlreadyExistsError,
  AdminBootstrapEmailTakenError,
  AdminBootstrapService,
  AdminBootstrapUniqueViolationError,
} from './admin-bootstrap.service';

describe('AdminBootstrapService', () => {
  const input = {
    fullName: 'ResQGrid Admin',
    email: 'admin@resqgrid.example',
    phone: '+14155550100',
    password: 'CorrectHorseBattery!',
  };

  let executeMock: jest.MockedFunction<(query: unknown) => Promise<unknown>>;
  let selectMock: jest.Mock;
  let insertMock: jest.Mock;
  let transactionMock: jest.Mock;
  let service: AdminBootstrapService;
  let hashSpy: jest.SpiedFunction<typeof passwordModule.hashPassword>;
  let insertValues: Record<string, unknown> | undefined;
  let superAdminRows: Array<{ id: string }>;
  let emailRows: Array<{ id: string }>;
  let insertShouldFailWithUnique: boolean;
  let selectCall = 0;

  beforeEach(() => {
    insertValues = undefined;
    superAdminRows = [];
    emailRows = [];
    insertShouldFailWithUnique = false;
    selectCall = 0;

    executeMock = jest.fn(() =>
      Promise.resolve([{ pg_advisory_xact_lock: '' }]),
    );

    selectMock = jest.fn(() => ({
      from: jest.fn(() => ({
        where: jest.fn(() => ({
          limit: jest.fn(() => {
            selectCall += 1;
            if (selectCall === 1) {
              return Promise.resolve([...superAdminRows]);
            }
            return Promise.resolve([...emailRows]);
          }),
        })),
      })),
    }));

    insertMock = jest.fn(() => ({
      values: jest.fn((values: Record<string, unknown>) => {
        insertValues = values;
        return {
          returning: jest.fn(() => {
            if (insertShouldFailWithUnique) {
              const error = new Error('duplicate key') as Error & {
                code: string;
              };
              error.code = '23505';
              return Promise.reject(error);
            }

            return Promise.resolve([
              {
                id: 'admin-1',
                email: String(values.email),
                fullName: String(values.fullName),
              },
            ]);
          }),
        };
      }),
    }));

    transactionMock = jest.fn(
      (callback: (tx: Record<string, unknown>) => Promise<unknown>) => {
        const tx = {
          execute: executeMock,
          select: selectMock,
          insert: insertMock,
        };
        return callback(tx);
      },
    );

    const database = {
      db: {
        transaction: transactionMock,
      },
    } as unknown as DatabaseService;

    service = new AdminBootstrapService(database);
    hashSpy = jest
      .spyOn(passwordModule, 'hashPassword')
      .mockResolvedValue('argon2-hash');
  });

  afterEach(() => {
    hashSpy.mockRestore();
  });

  it('creates the initial Super Admin with ACTIVE status and otpVerifiedAt set', async () => {
    const before = Date.now();

    const created = await service.bootstrap(input);

    const after = Date.now();
    expect(created).toEqual({
      id: 'admin-1',
      email: input.email,
      fullName: input.fullName,
    });
    expect(hashSpy).toHaveBeenCalledWith(input.password);
    expect(hashSpy).toHaveBeenCalledTimes(1);
    expect(executeMock).toHaveBeenCalledTimes(1);
    expect(transactionMock).toHaveBeenCalledTimes(1);

    const lockQuery = executeMock.mock.calls[0]?.[0];
    expect(sqlContains(lockQuery, 'pg_advisory_xact_lock')).toBe(true);
    expect(
      sqlContainsParam(lockQuery, SUPER_ADMIN_BOOTSTRAP_LOCK_CLASS_ID),
    ).toBe(true);
    expect(
      sqlContainsParam(lockQuery, SUPER_ADMIN_BOOTSTRAP_LOCK_OBJECT_ID),
    ).toBe(true);

    expect(insertValues).toMatchObject({
      fullName: input.fullName,
      email: input.email,
      phone: input.phone,
      passwordHash: 'argon2-hash',
      platformRole: 'SUPER_ADMIN',
      status: 'ACTIVE',
    });
    expect(insertValues?.otpVerifiedAt).toBeInstanceOf(Date);
    expect(
      (insertValues?.otpVerifiedAt as Date).getTime(),
    ).toBeGreaterThanOrEqual(before);
    expect((insertValues?.otpVerifiedAt as Date).getTime()).toBeLessThanOrEqual(
      after,
    );
  });

  it('cancels with the exact message when a Super Admin already exists and skips writes', async () => {
    superAdminRows = [{ id: 'existing-admin' }];

    const error = await service
      .bootstrap(input)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AdminBootstrapAlreadyExistsError);
    expect((error as Error).message).toBe(SUPER_ADMIN_ALREADY_EXISTS_MESSAGE);
    expect(insertMock).not.toHaveBeenCalled();
    expect(hashSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects duplicate email without promoting the existing account', async () => {
    emailRows = [{ id: 'existing-user' }];

    const error = await service
      .bootstrap(input)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AdminBootstrapEmailTakenError);
    expect((error as Error).message).toBe(SUPER_ADMIN_EMAIL_TAKEN_MESSAGE);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('maps unique constraint violations to a safe bootstrap error', async () => {
    insertShouldFailWithUnique = true;

    const error = await service
      .bootstrap(input)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AdminBootstrapUniqueViolationError);
    expect((error as Error).message).toBe(SUPER_ADMIN_UNIQUE_VIOLATION_MESSAGE);
  });

  it('acquires the advisory lock inside the same transaction before querying', async () => {
    const order: string[] = [];

    executeMock.mockImplementation(() => {
      order.push('lock');
      return Promise.resolve([]);
    });

    selectMock.mockImplementation(() => ({
      from: jest.fn(() => ({
        where: jest.fn(() => ({
          limit: jest.fn(() => {
            order.push(selectCall === 0 ? 'super-admin-query' : 'email-query');
            selectCall += 1;
            return Promise.resolve([]);
          }),
        })),
      })),
    }));

    insertMock.mockImplementation(() => ({
      values: jest.fn((values: Record<string, unknown>) => {
        order.push('insert');
        insertValues = values;
        return {
          returning: jest.fn(() =>
            Promise.resolve([
              {
                id: 'admin-1',
                email: input.email,
                fullName: input.fullName,
              },
            ]),
          ),
        };
      }),
    }));

    await service.bootstrap(input);

    expect(order).toEqual([
      'lock',
      'super-admin-query',
      'email-query',
      'insert',
    ]);
  });

  it('does not write when the transaction callback throws after the lock', async () => {
    superAdminRows = [{ id: 'existing-admin' }];

    await expect(service.bootstrap(input)).rejects.toBeInstanceOf(
      AdminBootstrapAlreadyExistsError,
    );
    expect(insertMock).not.toHaveBeenCalled();
    expect(executeMock).toHaveBeenCalledTimes(1);
  });

  it('documents the lock constants used by the SQL fragment', () => {
    const fragment = sql`SELECT pg_advisory_xact_lock(${SUPER_ADMIN_BOOTSTRAP_LOCK_CLASS_ID}, ${SUPER_ADMIN_BOOTSTRAP_LOCK_OBJECT_ID})`;
    expect(sqlContains(fragment, 'pg_advisory_xact_lock')).toBe(true);
    expect(
      sqlContainsParam(fragment, SUPER_ADMIN_BOOTSTRAP_LOCK_CLASS_ID),
    ).toBe(true);
    expect(
      sqlContainsParam(fragment, SUPER_ADMIN_BOOTSTRAP_LOCK_OBJECT_ID),
    ).toBe(true);
  });
});

function sqlContains(value: unknown, needle: string): boolean {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('queryChunks' in value)
  ) {
    return false;
  }

  const chunks = (value as { queryChunks: unknown[] }).queryChunks;
  return chunks.some((chunk) => {
    if (typeof chunk === 'string') {
      return chunk.includes(needle);
    }

    if (Array.isArray(chunk)) {
      return chunk.some(
        (part) => typeof part === 'string' && part.includes(needle),
      );
    }

    if (
      typeof chunk === 'object' &&
      chunk !== null &&
      'value' in chunk &&
      Array.isArray(chunk.value)
    ) {
      return (chunk as { value: unknown[] }).value.some(
        (part) => typeof part === 'string' && part.includes(needle),
      );
    }

    return false;
  });
}

function sqlContainsParam(value: unknown, param: number): boolean {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('queryChunks' in value)
  ) {
    return false;
  }

  return (value as { queryChunks: unknown[] }).queryChunks.some(
    (chunk) => chunk === param,
  );
}
