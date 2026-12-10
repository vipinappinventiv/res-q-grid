import { ConfigService } from '@nestjs/config';
import postgres from 'postgres';
import { PinoLogger } from 'nestjs-pino';
import type { AppConfig } from '../config/env.validation';
import { DATABASE_POOL_MAX } from '../constants/database.constants';
import { HEALTH_CHECK_TIMEOUT_MS } from '../constants/health.constants';
import { DATABASE_PING_TIMEOUT_MESSAGE } from '../constants/messages.constants';
import { DatabaseService } from './database.service';

jest.mock('postgres');
jest.mock('drizzle-orm/postgres-js', () => ({
  drizzle: jest.fn(() => ({})),
}));

const mockPostgres = postgres as unknown as jest.Mock;

type MockPendingQuery = Promise<unknown> & { cancel: jest.Mock };

describe('DatabaseService', () => {
  const databaseUrl = 'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
  let mockSql: jest.Mock & { end: jest.Mock };
  let logger: {
    setContext: jest.Mock;
    error: jest.Mock;
    info: jest.Mock;
    warn: jest.Mock;
  };
  let service: DatabaseService;
  let lastQuery: MockPendingQuery | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    lastQuery = undefined;

    mockSql = Object.assign(jest.fn(), {
      end: jest.fn().mockResolvedValue(undefined),
    });
    mockPostgres.mockReturnValue(mockSql);

    logger = {
      setContext: jest.fn(),
      error: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
    };

    const config = {
      get: jest.fn((key: keyof AppConfig) => {
        if (key === 'DATABASE_URL') {
          return databaseUrl;
        }

        throw new Error(`unexpected config key: ${String(key)}`);
      }),
    } as unknown as ConfigService<AppConfig, true>;

    service = new DatabaseService(config, logger as unknown as PinoLogger);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens the pool from DATABASE_URL', () => {
    expect(mockPostgres).toHaveBeenCalledWith(databaseUrl, {
      max: DATABASE_POOL_MAX,
    });
  });

  it('ping resolves when SELECT 1 succeeds', async () => {
    mockSql.mockImplementation(() => {
      lastQuery = Object.assign(Promise.resolve([{ '?column?': 1 }]), {
        cancel: jest.fn(),
      });
      return lastQuery;
    });

    await expect(service.ping()).resolves.toBeUndefined();
    expect(mockSql).toHaveBeenCalled();
    expect(lastQuery?.cancel).not.toHaveBeenCalled();
  });

  it('ping rejects when the query fails', async () => {
    mockSql.mockImplementation(() => {
      const failure = Promise.reject(new Error('connection refused'));
      void failure.catch(() => undefined);
      lastQuery = Object.assign(failure, {
        cancel: jest.fn(),
      });
      return lastQuery;
    });

    await expect(service.ping()).rejects.toThrow('connection refused');
    expect(lastQuery?.cancel).not.toHaveBeenCalled();
  });

  it('ping cancels the query and rejects on timeout', async () => {
    jest.useFakeTimers();

    mockSql.mockImplementation(() => {
      lastQuery = Object.assign(new Promise<never>(() => undefined), {
        cancel: jest.fn(),
      });
      return lastQuery;
    });

    const pending = service.ping();
    const expectation = expect(pending).rejects.toThrow(
      DATABASE_PING_TIMEOUT_MESSAGE,
    );

    await jest.advanceTimersByTimeAsync(HEALTH_CHECK_TIMEOUT_MS);

    await expectation;
    expect(lastQuery?.cancel).toHaveBeenCalledTimes(1);
  });
});
