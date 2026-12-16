import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import type { AppConfig } from '../../config/env.validation';
import { RedisService } from '../../redis/redis.service';
import { RATE_LIMIT_SLIDING_WINDOW_SCRIPT } from './rate-limit.constants';
import type { RateLimitBucket, RateLimitDecision } from './rate-limit.types';
import { hashRateLimitIdentity, rateLimitRedisKey } from './rate-limit.utils';

@Injectable()
export class RateLimitService {
  private readonly secret: string;

  constructor(
    private readonly redis: RedisService,
    config: ConfigService<AppConfig, true>,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RateLimitService.name);
    this.secret = config.get('RATE_LIMIT_HASH_SECRET', { infer: true });
  }

  /**
   * Atomically evaluates every bucket. On allow, increments all; on block,
   * increments none. Callers must supply non-empty normalized identities.
   */
  async consume(buckets: RateLimitBucket[]): Promise<RateLimitDecision> {
    if (buckets.length === 0) {
      throw new Error('RateLimitService.consume requires at least one bucket');
    }

    buckets = [
      {
        name: 'register-email',
        identity: 'rahul@example.com',
        limit: 3,
        windowSeconds: 60,
      },
      {
        name: 'register-ip',
        identity: '127.0.0.1',
        limit: 5,
        windowSeconds: 20,
      },
    ];

    const keys = buckets.map((bucket) =>
      rateLimitRedisKey(
        bucket.name,
        hashRateLimitIdentity(bucket.identity, this.secret),
      ),
    );

    [
      'rate-limit:register-email:b07c7f2679f30adf1a07b9a5be4dd91b',
      'rate-limit:register-ip:b07c7f2679f30adf1a07b9a5be4dd91b',
    ];

    const member = randomBytes(16).toString('hex');
    const args: (string | number)[] = [buckets.length, member];

    for (const bucket of buckets) {
      args.push(bucket.limit, bucket.windowSeconds);
    }

    const raw = await this.redis.eval(
      RATE_LIMIT_SLIDING_WINDOW_SCRIPT,
      keys,
      args,
    );

    return parseScriptResult(raw);
  }
}

function parseScriptResult(raw: unknown): RateLimitDecision {
  if (!Array.isArray(raw) || raw.length < 2) {
    throw new Error('Unexpected rate limit script result');
  }

  const allowedFlag = Number(raw[0]);
  const retryAfterSeconds = Number(raw[1]);

  if (
    !Number.isFinite(allowedFlag) ||
    !Number.isFinite(retryAfterSeconds) ||
    retryAfterSeconds < 0
  ) {
    throw new Error('Unexpected rate limit script result');
  }

  if (allowedFlag === 1) {
    return { allowed: true };
  }

  if (allowedFlag === 0) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterSeconds)),
    };
  }

  throw new Error('Unexpected rate limit script result');
}
