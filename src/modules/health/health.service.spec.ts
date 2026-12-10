import { DatabaseHealthChecker } from './checkers/database.health-checker';
import { RedisHealthChecker } from './checkers/redis.health-checker';
import type { HealthCheck } from './health-check';
import { HealthService } from './health.service';
import type { CheckStatus } from './health.types';

function createChecker(
  key: string,
  required: boolean,
  check: () => Promise<CheckStatus>,
): HealthCheck {
  return { key, required, check };
}

describe('HealthService', () => {
  it('reports ok and ready when application, database, and redis are up', async () => {
    const service = new HealthService(
      createChecker('database', true, () =>
        Promise.resolve('up'),
      ) as DatabaseHealthChecker,
      createChecker('redis', true, () =>
        Promise.resolve('up'),
      ) as RedisHealthChecker,
    );

    await expect(service.check()).resolves.toEqual({
      status: 'ok',
      ready: true,
      checks: {
        application: { status: 'up' },
        database: { status: 'up' },
        redis: { status: 'up' },
      },
    });
  });

  it('reports degraded and not ready when a required check is down', async () => {
    const service = new HealthService(
      createChecker('database', true, () =>
        Promise.resolve('down'),
      ) as DatabaseHealthChecker,
      createChecker('redis', true, () =>
        Promise.resolve('up'),
      ) as RedisHealthChecker,
    );

    await expect(service.check()).resolves.toEqual({
      status: 'degraded',
      ready: false,
      checks: {
        application: { status: 'up' },
        database: { status: 'down' },
        redis: { status: 'up' },
      },
    });
  });

  it('treats rejected checker promises as down', async () => {
    const service = new HealthService(
      createChecker('database', true, () =>
        Promise.resolve('up'),
      ) as DatabaseHealthChecker,
      createChecker('redis', true, () =>
        Promise.reject(new Error('redis://secret@localhost:6379 failed')),
      ) as RedisHealthChecker,
    );

    const report = await service.check();

    expect(report).toEqual({
      status: 'degraded',
      ready: false,
      checks: {
        application: { status: 'up' },
        database: { status: 'up' },
        redis: { status: 'down' },
      },
    });
    expect(JSON.stringify(report)).not.toContain('secret');
    expect(JSON.stringify(report)).not.toContain('localhost');
  });

  it('runs dependency checks concurrently and independently', async () => {
    let databaseStarted = false;
    let redisStarted = false;
    let databaseSawRedisStarted = false;
    let redisSawDatabaseStarted = false;
    let releaseDatabase!: () => void;
    let releaseRedis!: () => void;

    const databaseGate = new Promise<void>((resolve) => {
      releaseDatabase = resolve;
    });
    const redisGate = new Promise<void>((resolve) => {
      releaseRedis = resolve;
    });

    const service = new HealthService(
      createChecker('database', true, async () => {
        databaseStarted = true;
        databaseSawRedisStarted = redisStarted;
        await databaseGate;
        return 'up';
      }) as DatabaseHealthChecker,
      createChecker('redis', true, async () => {
        redisStarted = true;
        redisSawDatabaseStarted = databaseStarted;
        await redisGate;
        return 'down';
      }) as RedisHealthChecker,
    );

    const pending = service.check();

    await Promise.resolve();
    expect(databaseStarted).toBe(true);
    expect(redisStarted).toBe(true);
    expect(databaseSawRedisStarted || redisSawDatabaseStarted).toBe(true);

    releaseDatabase();
    releaseRedis();

    await expect(pending).resolves.toEqual({
      status: 'degraded',
      ready: false,
      checks: {
        application: { status: 'up' },
        database: { status: 'up' },
        redis: { status: 'down' },
      },
    });
  });

  it('keeps ready true when only an optional check is down', async () => {
    const database = createChecker('database', true, () =>
      Promise.resolve('up'),
    );
    const optional = createChecker('objectStorage', false, () =>
      Promise.resolve('down'),
    );

    const service = new HealthService(
      database as DatabaseHealthChecker,
      optional as RedisHealthChecker,
    );

    await expect(service.check()).resolves.toEqual({
      status: 'degraded',
      ready: true,
      checks: {
        application: { status: 'up' },
        database: { status: 'up' },
        objectStorage: { status: 'down' },
      },
    });
  });
});

describe('DatabaseHealthChecker', () => {
  it('maps ping success to up and ping failure to down', async () => {
    const up = new DatabaseHealthChecker({
      ping: jest.fn().mockResolvedValue(undefined),
    } as never);
    const down = new DatabaseHealthChecker({
      ping: jest.fn().mockRejectedValue(new Error('db down')),
    } as never);

    await expect(up.check()).resolves.toBe('up');
    await expect(down.check()).resolves.toBe('down');
  });
});

describe('RedisHealthChecker', () => {
  it('maps ping success to up and ping failure to down', async () => {
    const up = new RedisHealthChecker({
      ping: jest.fn().mockResolvedValue('PONG'),
    } as never);
    const down = new RedisHealthChecker({
      ping: jest.fn().mockRejectedValue(new Error('redis down')),
    } as never);

    await expect(up.check()).resolves.toBe('up');
    await expect(down.check()).resolves.toBe('down');
  });
});
