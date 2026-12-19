import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import type { AppConfig } from '../../config/env.validation';
import { OTP_CONSUME_SCRIPT } from '../../constants/otp.constants';
import { hashOtp } from '../../redis/redis.hash';
import { otpRedisKey, otpResendCooldownKey } from '../../redis/redis.keys';
import { RedisService } from '../../redis/redis.service';
import {
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
} from '../../redis/redis.ttl';
import { OtpService } from './otp.service';

const otpHashSecret = 'test-only-otp-hash-secret-32chars!';
const userId = 'user-42';
const purpose = 'registration';
const passwordResetPurpose = 'password_reset';
const redisKey = otpRedisKey(userId, purpose);
const cooldownKey = otpResendCooldownKey(userId, purpose);

describe('OtpService', () => {
  let redis: {
    set: jest.MockedFunction<
      (key: string, value: string, ttlSeconds: number) => Promise<'OK'>
    >;
    setIfAbsent: jest.MockedFunction<
      (key: string, value: string, ttlSeconds: number) => Promise<boolean>
    >;
    eval: jest.MockedFunction<
      (
        script: string,
        keys: readonly string[],
        args?: readonly (string | number)[],
      ) => Promise<unknown>
    >;
    get: jest.MockedFunction<(key: string) => Promise<string | null>>;
    del: jest.MockedFunction<(key: string) => Promise<number>>;
  };
  let service: OtpService;
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();

    redis = {
      set: jest.fn((key: string, value: string, _ttlSeconds: number) => {
        void _ttlSeconds;
        store.set(key, value);
        return Promise.resolve('OK' as const);
      }),
      setIfAbsent: jest.fn(
        (key: string, value: string, _ttlSeconds: number) => {
          void _ttlSeconds;
          if (store.has(key)) {
            return Promise.resolve(false);
          }
          store.set(key, value);
          return Promise.resolve(true);
        },
      ),
      eval: jest.fn(
        (
          _script: string,
          keys: readonly string[],
          args: readonly (string | number)[] = [],
        ) => {
          void _script;
          const key = keys[0] ?? '';
          const submitted = String(args[0]);
          const current = store.get(key);

          if (current === undefined) {
            return Promise.resolve(0);
          }

          if (current === submitted) {
            store.delete(key);
            return Promise.resolve(1);
          }

          return Promise.resolve(0);
        },
      ),
      get: jest.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
      del: jest.fn((key: string) => Promise.resolve(store.delete(key) ? 1 : 0)),
    };

    const config = {
      get: jest.fn((key: keyof AppConfig) => {
        if (key === 'OTP_HASH_SECRET') {
          return otpHashSecret;
        }

        throw new Error(`unexpected config key: ${String(key)}`);
      }),
    } as unknown as ConfigService<AppConfig, true>;

    service = new OtpService(redis as unknown as RedisService, config);
  });

  it('stores an HMAC hash, never the plaintext OTP', async () => {
    const otp = await service.issue(userId, purpose);

    expect(otp).toMatch(/^\d{6}$/);
    expect(redis.set).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledWith(
      redisKey,
      hashOtp(otp, otpHashSecret),
      OTP_TTL_SECONDS,
    );

    const stored = store.get(redisKey);
    expect(stored).toBeDefined();
    expect(stored).not.toBe(otp);
    expect(stored).toBe(
      createHmac('sha256', otpHashSecret).update(otp, 'utf8').digest('hex'),
    );
  });

  it('applies the 60-second TTL when storing', async () => {
    await service.issue(userId, purpose);

    expect(redis.set).toHaveBeenCalledWith(
      redisKey,
      expect.any(String),
      OTP_TTL_SECONDS,
    );
  });

  it('verifies a correct OTP successfully', async () => {
    const otp = await service.issue(userId, purpose);

    await expect(service.verifyAndConsume(userId, purpose, otp)).resolves.toBe(
      true,
    );
  });

  it('isolates registration and password-reset OTP purposes', async () => {
    const registrationOtp = await service.issue(userId, purpose);
    const resetOtp = await service.issue(userId, passwordResetPurpose);

    expect(store.has(otpRedisKey(userId, purpose))).toBe(true);
    expect(store.has(otpRedisKey(userId, passwordResetPurpose))).toBe(true);

    await expect(
      service.verifyAndConsume(userId, purpose, resetOtp),
    ).resolves.toBe(false);
    await expect(
      service.verifyAndConsume(userId, passwordResetPurpose, registrationOtp),
    ).resolves.toBe(false);
    await expect(
      service.verifyAndConsume(userId, purpose, registrationOtp),
    ).resolves.toBe(true);
    await expect(
      service.verifyAndConsume(userId, passwordResetPurpose, resetOtp),
    ).resolves.toBe(true);
  });

  it('rejects an incorrect OTP without deleting the stored hash', async () => {
    const otp = await service.issue(userId, purpose);
    const wrongOtp = otp === '000000' ? '000001' : '000000';
    const storedBefore = store.get(redisKey);

    await expect(
      service.verifyAndConsume(userId, purpose, wrongOtp),
    ).resolves.toBe(false);

    expect(store.get(redisKey)).toBe(storedBefore);
    expect(store.get(redisKey)).toBe(hashOtp(otp, otpHashSecret));
  });

  it('consumes the OTP on successful verification', async () => {
    const otp = await service.issue(userId, purpose);

    await expect(service.verifyAndConsume(userId, purpose, otp)).resolves.toBe(
      true,
    );
    expect(store.has(redisKey)).toBe(false);
  });

  it('rejects an expired or missing OTP', async () => {
    await expect(
      service.verifyAndConsume(userId, purpose, '123456'),
    ).resolves.toBe(false);
  });

  it('rejects reuse of a consumed OTP', async () => {
    const otp = await service.issue(userId, purpose);

    await expect(service.verifyAndConsume(userId, purpose, otp)).resolves.toBe(
      true,
    );
    await expect(service.verifyAndConsume(userId, purpose, otp)).resolves.toBe(
      false,
    );
  });

  it('passes the consume Lua script with the namespaced key and HMAC arg', async () => {
    const otp = await service.issue(userId, purpose);
    redis.eval.mockClear();

    await service.verifyAndConsume(userId, purpose, otp);

    expect(redis.eval).toHaveBeenCalledTimes(1);
    expect(redis.eval).toHaveBeenCalledWith(
      OTP_CONSUME_SCRIPT,
      [redisKey],
      [hashOtp(otp, otpHashSecret)],
    );
    expect(OTP_CONSUME_SCRIPT).toContain("redis.call('GET'");
    expect(OTP_CONSUME_SCRIPT).toContain("redis.call('DEL'");
  });

  it('allows only one concurrent verification to succeed', async () => {
    const otp = await service.issue(userId, purpose);

    const results = await Promise.all([
      service.verifyAndConsume(userId, purpose, otp),
      service.verifyAndConsume(userId, purpose, otp),
      service.verifyAndConsume(userId, purpose, otp),
    ]);

    expect(results.filter((ok) => ok)).toHaveLength(1);
    expect(results.filter((ok) => !ok)).toHaveLength(2);
    expect(store.has(redisKey)).toBe(false);
  });

  it('clear deletes a stored OTP key', async () => {
    await service.issue(userId, purpose);
    expect(store.has(redisKey)).toBe(true);

    await service.clear(userId, purpose);

    expect(redis.del).toHaveBeenCalledWith(redisKey);
    expect(store.has(redisKey)).toBe(false);
  });

  it('acquireResendCooldown uses atomic SET NX EX for the cooldown key', async () => {
    await expect(service.acquireResendCooldown(userId, purpose)).resolves.toBe(
      true,
    );

    expect(redis.setIfAbsent).toHaveBeenCalledWith(
      cooldownKey,
      '1',
      OTP_RESEND_COOLDOWN_SECONDS,
    );
    expect(store.get(cooldownKey)).toBe('1');
  });

  it('acquireResendCooldown fails when the cooldown is already held', async () => {
    await expect(service.acquireResendCooldown(userId, purpose)).resolves.toBe(
      true,
    );
    await expect(service.acquireResendCooldown(userId, purpose)).resolves.toBe(
      false,
    );
  });

  it('clearResendCooldown removes the cooldown key', async () => {
    await service.acquireResendCooldown(userId, purpose);
    expect(store.has(cooldownKey)).toBe(true);

    await service.clearResendCooldown(userId, purpose);

    expect(redis.del).toHaveBeenCalledWith(cooldownKey);
    expect(store.has(cooldownKey)).toBe(false);
  });
});
