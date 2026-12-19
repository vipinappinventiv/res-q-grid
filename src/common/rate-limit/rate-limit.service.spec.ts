import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import type { AppConfig } from '../../config/env.validation';
import { hashRateLimitIdentity } from '../../redis/redis.hash';
import { rateLimitRedisKey } from '../../redis/redis.keys';
import { RedisService } from '../../redis/redis.service';
import { RATE_LIMIT_SLIDING_WINDOW_SCRIPT } from './rate-limit.constants';
import { RateLimitService } from './rate-limit.service';
import { RateLimitSourceType } from './rate-limit.types';
import {
  assertValidRateLimitOptions,
  normalizeRateLimitIdentity,
} from './rate-limit.utils';

const rateLimitHashSecret = 'test-only-rate-limit-hash-secret!!';

describe('normalizeRateLimitIdentity', () => {
  it('lowercases and trims email-shaped values', () => {
    expect(normalizeRateLimitIdentity('  User@Example.COM ')).toBe(
      'user@example.com',
    );
  });

  it('compacts phone-shaped values like register/login DTOs', () => {
    expect(normalizeRateLimitIdentity('  +91 98765 43210 ')).toBe(
      '+919876543210',
    );
    expect(normalizeRateLimitIdentity('00 1 (415) 555-2671')).toBe(
      '+14155552671',
    );
  });
});

describe('hashRateLimitIdentity / rateLimitRedisKey', () => {
  it('builds HMAC-based Redis keys without embedding the raw identity', () => {
    const identity = 'user@example.com';
    const hmac = hashRateLimitIdentity(identity, rateLimitHashSecret);
    const key = rateLimitRedisKey('login-identifier', hmac);

    expect(hmac).toHaveLength(64);
    expect(key).toBe(`rate-limit:login-identifier:${hmac}`);
    expect(key.includes(identity)).toBe(false);
    expect(key.includes('@')).toBe(false);
  });

  it('is stable for the same identity and secret', () => {
    expect(hashRateLimitIdentity('abc', rateLimitHashSecret)).toBe(
      hashRateLimitIdentity('abc', rateLimitHashSecret),
    );
  });
});

describe('assertValidRateLimitOptions', () => {
  it('accepts a valid multi-policy configuration', () => {
    expect(() =>
      assertValidRateLimitOptions({
        policies: [
          {
            name: 'login-ip',
            source: { type: RateLimitSourceType.IP },
            limit: 10,
            windowSeconds: 900,
          },
          {
            name: 'login-identifier',
            source: {
              type: RateLimitSourceType.BODY_FIELD,
              field: 'identifier',
            },
            limit: 10,
            windowSeconds: 900,
          },
        ],
      }),
    ).not.toThrow();
  });

  it.each([
    {
      label: 'empty policies',
      options: { policies: [] },
    },
    {
      label: 'invalid limit',
      options: {
        policies: [
          {
            name: 'x',
            source: { type: RateLimitSourceType.IP },
            limit: 0,
            windowSeconds: 60,
          },
        ],
      },
    },
    {
      label: 'invalid window',
      options: {
        policies: [
          {
            name: 'x',
            source: { type: RateLimitSourceType.IP },
            limit: 1,
            windowSeconds: 0,
          },
        ],
      },
    },
    {
      label: 'duplicate names',
      options: {
        policies: [
          {
            name: 'same',
            source: { type: RateLimitSourceType.IP },
            limit: 1,
            windowSeconds: 60,
          },
          {
            name: 'same',
            source: { type: RateLimitSourceType.AUTH_USER },
            limit: 1,
            windowSeconds: 60,
          },
        ],
      },
    },
    {
      label: 'bad BODY_FIELD',
      options: {
        policies: [
          {
            name: 'x',
            source: {
              type: RateLimitSourceType.BODY_FIELD,
              field: '__proto__',
            },
            limit: 1,
            windowSeconds: 60,
          },
        ],
      },
    },
  ])('rejects $label', ({ options }) => {
    expect(() =>
      assertValidRateLimitOptions(
        options as Parameters<typeof assertValidRateLimitOptions>[0],
      ),
    ).toThrow(/RateLimit/);
  });
});

describe('RateLimitService', () => {
  let redis: {
    eval: jest.MockedFunction<
      (
        script: string,
        keys: readonly string[],
        args?: readonly (string | number)[],
      ) => Promise<unknown>
    >;
  };
  let service: RateLimitService;
  let clockMs: number;
  let sets: Map<string, Map<string, number>>;

  beforeEach(() => {
    clockMs = 1_700_000_000_000;
    sets = new Map();

    redis = {
      eval: jest.fn(
        (
          script: string,
          keys: readonly string[],
          args: readonly (string | number)[] = [],
        ) => {
          expect(script).toBe(RATE_LIMIT_SLIDING_WINDOW_SCRIPT);
          return Promise.resolve(
            simulateSlidingWindow(sets, clockMs, keys, args),
          );
        },
      ),
    };

    const config = {
      get: jest.fn((key: keyof AppConfig) => {
        if (key === 'RATE_LIMIT_HASH_SECRET') {
          return rateLimitHashSecret;
        }

        throw new Error(`unexpected config key: ${String(key)}`);
      }),
    } as unknown as ConfigService<AppConfig, true>;

    const logger = {
      setContext: jest.fn(),
      error: jest.fn(),
    } as unknown as PinoLogger;

    service = new RateLimitService(
      redis as unknown as RedisService,
      config,
      logger,
    );
  });

  it('allows when every bucket is under its limit and increments all', async () => {
    const decision = await service.consume([
      {
        name: 'login-ip',
        identity: '203.0.113.10',
        limit: 2,
        windowSeconds: 60,
      },
      {
        name: 'login-identifier',
        identity: 'user@example.com',
        limit: 2,
        windowSeconds: 60,
      },
    ]);

    expect(decision).toEqual({ allowed: true });
    expect(redis.eval).toHaveBeenCalledTimes(1);

    const [, keys, args] = redis.eval.mock.calls[0];
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(
      rateLimitRedisKey(
        'login-ip',
        hashRateLimitIdentity('203.0.113.10', rateLimitHashSecret),
      ),
    );
    expect(keys[1]).toBe(
      rateLimitRedisKey(
        'login-identifier',
        hashRateLimitIdentity('user@example.com', rateLimitHashSecret),
      ),
    );
    expect(args?.[0]).toBe(2);
    expect(typeof args?.[1]).toBe('string');
    expect(String(args?.[1])).toHaveLength(32);
    expect(args?.slice(2)).toEqual([2, 60, 2, 60]);

    expect(sets.get(keys[0])?.size).toBe(1);
    expect(sets.get(keys[1])?.size).toBe(1);
  });

  it('blocks register-style multi-bucket checks without incrementing any bucket', async () => {
    const emailKey = rateLimitRedisKey(
      'register-email',
      hashRateLimitIdentity('ada@example.com', rateLimitHashSecret),
    );
    const phoneKey = rateLimitRedisKey(
      'register-phone',
      hashRateLimitIdentity('+14155552671', rateLimitHashSecret),
    );
    const ipKey = rateLimitRedisKey(
      'register-ip',
      hashRateLimitIdentity('203.0.113.10', rateLimitHashSecret),
    );

    seedMember(sets, emailKey, 'prior-1', clockMs - 1_000);
    seedMember(sets, emailKey, 'prior-2', clockMs - 500);
    seedMember(sets, emailKey, 'prior-3', clockMs - 100);

    const decision = await service.consume([
      {
        name: 'register-ip',
        identity: '203.0.113.10',
        limit: 5,
        windowSeconds: 900,
      },
      {
        name: 'register-email',
        identity: 'ada@example.com',
        limit: 3,
        windowSeconds: 900,
      },
      {
        name: 'register-phone',
        identity: '+14155552671',
        limit: 3,
        windowSeconds: 900,
      },
    ]);

    expect(decision.allowed).toBe(false);
    expect(sets.get(emailKey)?.size).toBe(3);
    expect(sets.get(phoneKey)?.size ?? 0).toBe(0);
    expect(sets.get(ipKey)?.size ?? 0).toBe(0);
  });

  it('blocks when one bucket is exhausted without incrementing any bucket', async () => {
    const ipKey = rateLimitRedisKey(
      'login-ip',
      hashRateLimitIdentity('203.0.113.10', rateLimitHashSecret),
    );
    const idKey = rateLimitRedisKey(
      'login-identifier',
      hashRateLimitIdentity('user@example.com', rateLimitHashSecret),
    );

    seedMember(sets, ipKey, 'prior-a', clockMs - 1_000);
    seedMember(sets, ipKey, 'prior-b', clockMs - 500);

    const beforeIp = new Map(sets.get(ipKey));
    const beforeId = sets.get(idKey);

    const decision = await service.consume([
      {
        name: 'login-ip',
        identity: '203.0.113.10',
        limit: 2,
        windowSeconds: 60,
      },
      {
        name: 'login-identifier',
        identity: 'user@example.com',
        limit: 5,
        windowSeconds: 60,
      },
    ]);

    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      expect(decision.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    }

    expect(sets.get(ipKey)).toEqual(beforeIp);
    expect(sets.get(idKey)).toEqual(beforeId);
  });

  it('checks multiple buckets atomically before any increment', async () => {
    const ipKey = rateLimitRedisKey(
      'a',
      hashRateLimitIdentity('1.1.1.1', rateLimitHashSecret),
    );
    const idKey = rateLimitRedisKey(
      'b',
      hashRateLimitIdentity('id', rateLimitHashSecret),
    );

    seedMember(sets, idKey, 'prior', clockMs - 100);

    const decision = await service.consume([
      { name: 'a', identity: '1.1.1.1', limit: 1, windowSeconds: 60 },
      { name: 'b', identity: 'id', limit: 1, windowSeconds: 60 },
    ]);

    expect(decision.allowed).toBe(false);
    expect(sets.get(ipKey)?.size ?? 0).toBe(0);
    expect(sets.get(idKey)?.size).toBe(1);
  });

  it('removes expired sorted-set entries before counting', async () => {
    const key = rateLimitRedisKey(
      'login-ip',
      hashRateLimitIdentity('203.0.113.10', rateLimitHashSecret),
    );

    seedMember(sets, key, 'expired', clockMs - 120_000);
    seedMember(sets, key, 'fresh', clockMs - 1_000);

    const decision = await service.consume([
      {
        name: 'login-ip',
        identity: '203.0.113.10',
        limit: 2,
        windowSeconds: 60,
      },
    ]);

    expect(decision).toEqual({ allowed: true });
    expect(sets.get(key)?.has('expired')).toBe(false);
    expect(sets.get(key)?.size).toBe(2);
  });

  it('supports different windows per bucket when computing retry-after', async () => {
    const shortKey = rateLimitRedisKey(
      'short',
      hashRateLimitIdentity('x', rateLimitHashSecret),
    );

    seedMember(sets, shortKey, 'only', clockMs - 5_000);

    const decision = await service.consume([
      { name: 'short', identity: 'x', limit: 1, windowSeconds: 30 },
      { name: 'long', identity: 'y', limit: 5, windowSeconds: 900 },
    ]);

    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      // oldest at now-5s, window 30s → ~25s remaining
      expect(decision.retryAfterSeconds).toBe(25);
    }
  });

  it('uses a unique request member on each consume', async () => {
    await service.consume([
      { name: 'ip', identity: '1.1.1.1', limit: 10, windowSeconds: 60 },
    ]);
    await service.consume([
      { name: 'ip', identity: '1.1.1.1', limit: 10, windowSeconds: 60 },
    ]);

    const memberA = String(redis.eval.mock.calls[0][2]![1]);
    const memberB = String(redis.eval.mock.calls[1][2]![1]);
    expect(memberA).not.toBe(memberB);
  });

  it('propagates Redis failures for fail-closed handling by the guard', async () => {
    redis.eval.mockRejectedValueOnce(new Error('Redis connection lost'));

    await expect(
      service.consume([
        { name: 'ip', identity: '1.1.1.1', limit: 1, windowSeconds: 60 },
      ]),
    ).rejects.toThrow('Redis connection lost');
  });

  it('rejects unexpected script payloads', async () => {
    redis.eval.mockResolvedValueOnce('ok');

    await expect(
      service.consume([
        { name: 'ip', identity: '1.1.1.1', limit: 1, windowSeconds: 60 },
      ]),
    ).rejects.toThrow('Unexpected rate limit script result');
  });
});

function seedMember(
  sets: Map<string, Map<string, number>>,
  key: string,
  member: string,
  scoreMs: number,
): void {
  let bucket = sets.get(key);
  if (bucket === undefined) {
    bucket = new Map();
    sets.set(key, bucket);
  }
  bucket.set(member, scoreMs);
}

/**
 * JS mirror of RATE_LIMIT_SLIDING_WINDOW_SCRIPT for unit tests (no live Redis).
 */
function simulateSlidingWindow(
  sets: Map<string, Map<string, number>>,
  nowMs: number,
  keys: readonly string[],
  args: readonly (string | number)[],
): [number, number] {
  const n = Number(args[0]);
  const member = String(args[1]);
  let blocked = false;
  let maxRetryS = 0;

  for (let i = 0; i < n; i += 1) {
    const key = keys[i];
    const limit = Number(args[2 + i * 2]);
    const windowS = Number(args[2 + i * 2 + 1]);
    const windowMs = windowS * 1000;
    const cutoff = nowMs - windowMs;
    const bucket = sets.get(key);

    if (bucket !== undefined) {
      for (const [entry, score] of bucket) {
        if (score <= cutoff) {
          bucket.delete(entry);
        }
      }
    }

    const count = bucket?.size ?? 0;

    if (count >= limit) {
      blocked = true;
      let oldest = Number.POSITIVE_INFINITY;
      if (bucket !== undefined) {
        for (const score of bucket.values()) {
          if (score < oldest) {
            oldest = score;
          }
        }
      }
      const retryS =
        oldest === Number.POSITIVE_INFINITY
          ? windowS
          : Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      if (retryS > maxRetryS) {
        maxRetryS = retryS;
      }
    }
  }

  if (blocked) {
    return [0, maxRetryS];
  }

  for (let i = 0; i < n; i += 1) {
    const key = keys[i];
    let bucket = sets.get(key);
    if (bucket === undefined) {
      bucket = new Map();
      sets.set(key, bucket);
    }
    bucket.set(member, nowMs);
  }

  return [1, 0];
}
