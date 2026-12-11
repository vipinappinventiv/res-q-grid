import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { PinoLogger } from 'nestjs-pino';
import type { AppConfig } from '../config/env.validation';
import {
  REDIS_CLIENT_ERROR_MESSAGE,
  REDIS_CLOSING_MESSAGE,
  REDIS_PING_TIMEOUT_MESSAGE,
  REDIS_SHUTDOWN_FALLBACK_MESSAGE,
} from '../constants/messages.constants';
import {
  REDIS_COMMAND_TIMEOUT_MS,
  REDIS_CONNECT_TIMEOUT_MS,
  REDIS_SHUTDOWN_TIMEOUT_SECONDS,
} from '../constants/redis.constants';
import { createRedisConnectionOptions, RedisService } from './redis.service';

jest.mock('ioredis');

const MockRedis = Redis as unknown as jest.Mock;

type MockRedisClient = {
  status: string;
  on: jest.Mock;
  ping: jest.Mock;
  get: jest.Mock;
  set: jest.Mock;
  del: jest.Mock;
  eval: jest.Mock;
  quit: jest.Mock;
  disconnect: jest.Mock;
};

describe('createRedisConnectionOptions', () => {
  it('builds lazy, fail-fast options from the Redis URL', () => {
    expect(createRedisConnectionOptions('redis://localhost:6379')).toEqual({
      url: 'redis://localhost:6379',
      lazyConnect: true,
      connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
      commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
      enableOfflineQueue: false,
    });
  });
});

describe('RedisService', () => {
  const redisUrl = 'redis://localhost:6379';
  let mockClient: MockRedisClient;
  let redisErrorHandler: ((error: Error) => void) | undefined;
  let logger: {
    setContext: jest.Mock;
    error: jest.Mock;
    info: jest.Mock;
    warn: jest.Mock;
  };
  let service: RedisService;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    redisErrorHandler = undefined;

    mockClient = {
      status: 'ready',
      on: jest.fn((event: string, handler: (error: Error) => void) => {
        if (event === 'error') {
          redisErrorHandler = handler;
        }
      }),
      ping: jest.fn(),
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      eval: jest.fn(),
      quit: jest.fn(),
      disconnect: jest.fn(),
    };
    MockRedis.mockImplementation(() => mockClient);

    logger = {
      setContext: jest.fn(),
      error: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
    };

    const config = {
      get: jest.fn((key: keyof AppConfig) => {
        if (key === 'REDIS_URL') {
          return redisUrl;
        }

        throw new Error(`unexpected config key: ${String(key)}`);
      }),
    } as unknown as ConfigService<AppConfig, true>;

    service = new RedisService(config, logger as unknown as PinoLogger);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('creates a lazy ioredis client from REDIS_URL without connecting at construct', () => {
    expect(MockRedis).toHaveBeenCalledTimes(1);
    expect(MockRedis).toHaveBeenCalledWith(redisUrl, {
      lazyConnect: true,
      connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
      commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
      enableOfflineQueue: false,
    });
    expect(mockClient.on).toHaveBeenCalledWith('error', expect.any(Function));
    expect(mockClient.ping).not.toHaveBeenCalled();
  });

  it('exposes connection options for separate BullMQ-style clients', () => {
    expect(service.getConnectionOptions()).toEqual({
      url: redisUrl,
      lazyConnect: true,
      connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
      commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
      enableOfflineQueue: false,
    });
  });

  it('logs Redis errors without the connection URL', () => {
    expect(redisErrorHandler).toBeDefined();
    redisErrorHandler!(new Error('connect ECONNREFUSED'));

    expect(logger.error).toHaveBeenCalledWith(
      { err: { name: 'Error', message: 'connect ECONNREFUSED' } },
      REDIS_CLIENT_ERROR_MESSAGE,
    );
    const logged = JSON.stringify(logger.error.mock.calls[0]);
    expect(logged).not.toContain(redisUrl);
    expect(logged).not.toContain('localhost');
  });

  it('ping resolves when Redis responds', async () => {
    mockClient.ping.mockResolvedValue('PONG');

    await expect(service.ping()).resolves.toBe('PONG');
  });

  it('ping rejects when Redis returns an error', async () => {
    mockClient.ping.mockRejectedValue(new Error('READONLY'));

    await expect(service.ping()).rejects.toThrow('READONLY');
  });

  it('ping rejects after the command timeout', async () => {
    jest.useFakeTimers();
    mockClient.ping.mockImplementation(() => new Promise(() => undefined));

    const pending = service.ping();
    const expectation = expect(pending).rejects.toThrow(
      REDIS_PING_TIMEOUT_MESSAGE,
    );

    await jest.advanceTimersByTimeAsync(REDIS_COMMAND_TIMEOUT_MS);

    await expectation;
  });

  it('get returns the value from ioredis', async () => {
    mockClient.get.mockResolvedValue('stored');

    await expect(service.get('otp:user-1')).resolves.toBe('stored');
    expect(mockClient.get).toHaveBeenCalledWith('otp:user-1');
  });

  it('get returns null when the key is missing', async () => {
    mockClient.get.mockResolvedValue(null);

    await expect(service.get('otp:missing')).resolves.toBeNull();
  });

  it('get propagates Redis errors', async () => {
    mockClient.get.mockRejectedValue(new Error('READONLY'));

    await expect(service.get('otp:user-1')).rejects.toThrow('READONLY');
  });

  it('set stores a value with EX expiry seconds', async () => {
    mockClient.set.mockResolvedValue('OK');

    await expect(service.set('otp:user-1', 'hashed', 60)).resolves.toBe('OK');
    expect(mockClient.set).toHaveBeenCalledWith(
      'otp:user-1',
      'hashed',
      'EX',
      60,
    );
  });

  it('set propagates Redis errors', async () => {
    mockClient.set.mockRejectedValue(new Error('OOM'));

    await expect(service.set('otp:user-1', 'hashed', 60)).rejects.toThrow(
      'OOM',
    );
  });

  it('setIfAbsent returns true when Redis creates the key with NX', async () => {
    mockClient.set.mockResolvedValue('OK');

    await expect(
      service.setIfAbsent('otp:resend-cooldown:registration:user-1', '1', 60),
    ).resolves.toBe(true);
    expect(mockClient.set).toHaveBeenCalledWith(
      'otp:resend-cooldown:registration:user-1',
      '1',
      'EX',
      60,
      'NX',
    );
  });

  it('setIfAbsent returns false when the key already exists', async () => {
    mockClient.set.mockResolvedValue(null);

    await expect(
      service.setIfAbsent('otp:resend-cooldown:registration:user-1', '1', 60),
    ).resolves.toBe(false);
  });

  it('del deletes a key and returns the removed count', async () => {
    mockClient.del.mockResolvedValue(1);

    await expect(service.del('otp:user-1')).resolves.toBe(1);
    expect(mockClient.del).toHaveBeenCalledWith('otp:user-1');
  });

  it('del propagates Redis errors', async () => {
    mockClient.del.mockRejectedValue(new Error('LOADING'));

    await expect(service.del('otp:user-1')).rejects.toThrow('LOADING');
  });

  it('eval runs a script with numkeys, keys, and args', async () => {
    mockClient.eval.mockResolvedValue(1);

    await expect(
      service.eval('return ARGV[1]', ['otp:user-1'], ['token', 5]),
    ).resolves.toBe(1);
    expect(mockClient.eval).toHaveBeenCalledWith(
      'return ARGV[1]',
      1,
      'otp:user-1',
      'token',
      5,
    );
  });

  it('eval supports scripts with no keys or args', async () => {
    mockClient.eval.mockResolvedValue('ok');

    await expect(service.eval('return "ok"', [])).resolves.toBe('ok');
    expect(mockClient.eval).toHaveBeenCalledWith('return "ok"', 0);
  });

  it('eval propagates Redis errors', async () => {
    mockClient.eval.mockRejectedValue(new Error('NOSCRIPT'));

    await expect(service.eval('return 1', [], [])).rejects.toThrow('NOSCRIPT');
  });

  it('closes with quit when shutdown finishes in time', async () => {
    mockClient.quit.mockResolvedValue('OK');

    await service.onModuleDestroy();

    expect(logger.info).toHaveBeenCalledWith(REDIS_CLOSING_MESSAGE);
    expect(mockClient.quit).toHaveBeenCalledTimes(1);
    expect(mockClient.disconnect).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('disconnects without quit when the client never connected', async () => {
    mockClient.status = 'wait';

    await service.onModuleDestroy();

    expect(mockClient.quit).not.toHaveBeenCalled();
    expect(mockClient.disconnect).toHaveBeenCalledTimes(1);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('falls back to disconnect when quit times out', async () => {
    jest.useFakeTimers();
    mockClient.quit.mockImplementation(() => new Promise(() => undefined));

    const pending = service.onModuleDestroy();
    const expectation = pending.then(() => {
      expect(logger.warn).toHaveBeenCalledWith(REDIS_SHUTDOWN_FALLBACK_MESSAGE);
      expect(mockClient.disconnect).toHaveBeenCalledTimes(1);
    });

    await jest.advanceTimersByTimeAsync(REDIS_SHUTDOWN_TIMEOUT_SECONDS * 1000);

    await expectation;
  });

  it('falls back to disconnect when quit rejects', async () => {
    mockClient.quit.mockRejectedValue(new Error('already closed'));

    await service.onModuleDestroy();

    expect(logger.warn).toHaveBeenCalledWith(REDIS_SHUTDOWN_FALLBACK_MESSAGE);
    expect(mockClient.disconnect).toHaveBeenCalledTimes(1);
  });
});
