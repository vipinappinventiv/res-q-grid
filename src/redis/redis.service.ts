import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis, { type RedisOptions } from 'ioredis';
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

export type RedisConnectionOptions = RedisOptions & {
  url: string;
};

/**
 * Builds options for a new ioredis client (or later BullMQ `connection`).
 * Callers create their own clients; do not share the app singleton for
 * blocking/subscriber use.
 */
export function createRedisConnectionOptions(
  redisUrl: string,
): RedisConnectionOptions {
  return {
    url: redisUrl,
    lazyConnect: true,
    connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
    commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
    enableOfflineQueue: false,
  };
}

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis;
  private readonly connectionOptions: RedisConnectionOptions;

  constructor(
    config: ConfigService<AppConfig, true>,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RedisService.name);
    this.connectionOptions = createRedisConnectionOptions(
      config.get('REDIS_URL', { infer: true }),
    );
    const { url, ...options } = this.connectionOptions;
    this.client = new Redis(url, options);
    this.client.on('error', (error: Error) => {
      this.logger.error(
        { err: { name: error.name, message: error.message } },
        REDIS_CLIENT_ERROR_MESSAGE,
      );
    });
  }

  /** Same validated options BullMQ (or other clients) can use later. */
  getConnectionOptions(): RedisConnectionOptions {
    return { ...this.connectionOptions };
  }

  async ping(): Promise<string> {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      return await Promise.race([
        this.client.ping(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error(REDIS_PING_TIMEOUT_MESSAGE));
          }, REDIS_COMMAND_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  /** SET with EX — expiry is required so keys cannot be stored permanently by accident. */
  async set(key: string, value: string, ttlSeconds: number): Promise<'OK'> {
    return this.client.set(key, value, 'EX', ttlSeconds);
  }

  /**
   * Atomic SET NX EX — returns true only when the key was created.
   * Used for OTP resend cooldown so concurrent callers cannot both proceed.
   */
  async setIfAbsent(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    //NX ka matlab: agar key pehle se exist karti hai toh usko dobara set mat karo.
    const result = await this.client.set(key, value, 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }

  async del(key: string): Promise<number> {
    return this.client.del(key);
  }

  async eval(
    script: string,
    keys: readonly string[],
    args: readonly (string | number)[] = [],
  ): Promise<unknown> {
    return this.client.eval(script, keys.length, ...keys, ...args);
  }

  async onModuleDestroy(): Promise<void> {
    this.logger.info(REDIS_CLOSING_MESSAGE);

    if (this.client.status === 'wait' || this.client.status === 'end') {
      this.client.disconnect();
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      await Promise.race([
        this.client.quit(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error(REDIS_SHUTDOWN_FALLBACK_MESSAGE));
          }, REDIS_SHUTDOWN_TIMEOUT_SECONDS * 1000);
        }),
      ]);
    } catch {
      this.logger.warn(REDIS_SHUTDOWN_FALLBACK_MESSAGE);
      this.client.disconnect();
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
}
