import {
  ExecutionContext,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { PinoLogger } from 'nestjs-pino';
import { RATE_LIMIT_METADATA_KEY } from '../../common/rate-limit/rate-limit.constants';
import { RateLimitGuard } from '../../common/rate-limit/rate-limit.guard';
import { RateLimitService } from '../../common/rate-limit/rate-limit.service';
import { assertValidRateLimitOptions } from '../../common/rate-limit/rate-limit.utils';
import {
  RATE_LIMIT_EXCEEDED_MESSAGE,
  RATE_LIMIT_UNAVAILABLE_MESSAGE,
} from '../../constants/messages.constants';
import { AuthController } from './auth.controller';
import { LOGIN_RATE_LIMIT, REGISTER_RATE_LIMIT } from './auth.rate-limit';

describe('auth rate-limit policies', () => {
  it('defines valid register and login policies', () => {
    expect(() =>
      assertValidRateLimitOptions(REGISTER_RATE_LIMIT),
    ).not.toThrow();
    expect(() => assertValidRateLimitOptions(LOGIN_RATE_LIMIT)).not.toThrow();
    expect(REGISTER_RATE_LIMIT.policies.map((policy) => policy.name)).toEqual([
      'register-ip',
      'register-email',
      'register-phone',
    ]);
    expect(LOGIN_RATE_LIMIT.policies.map((policy) => policy.name)).toEqual([
      'login-ip',
      'login-identifier',
    ]);
  });

  it('attaches RateLimitGuard and policy metadata to register and login', () => {
    const register = Object.getOwnPropertyDescriptor(
      AuthController.prototype,
      'register',
    )?.value as ((...args: never[]) => unknown) | undefined;
    const login = Object.getOwnPropertyDescriptor(
      AuthController.prototype,
      'login',
    )?.value as ((...args: never[]) => unknown) | undefined;

    expect(Reflect.getMetadata(GUARDS_METADATA, register)).toEqual([
      RateLimitGuard,
    ]);
    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, register)).toEqual(
      REGISTER_RATE_LIMIT,
    );

    expect(Reflect.getMetadata(GUARDS_METADATA, login)).toEqual([
      RateLimitGuard,
    ]);
    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, login)).toEqual(
      LOGIN_RATE_LIMIT,
    );
  });
});

describe('auth RateLimitGuard application', () => {
  let reflector: { getAllAndOverride: jest.Mock };
  let rateLimit: { consume: jest.Mock };
  let guard: RateLimitGuard;
  let responseHeaders: Record<string, string>;

  beforeEach(() => {
    responseHeaders = {};
    reflector = {
      getAllAndOverride: jest.fn(),
    };
    rateLimit = {
      consume: jest.fn().mockResolvedValue({ allowed: true }),
    };
    guard = new RateLimitGuard(
      reflector as unknown as Reflector,
      rateLimit as unknown as RateLimitService,
      {
        setContext: jest.fn(),
        error: jest.fn(),
      } as unknown as PinoLogger,
    );
  });

  it('allows register requests below all three limits', async () => {
    reflector.getAllAndOverride.mockReturnValue(REGISTER_RATE_LIMIT);

    await expect(
      guard.canActivate(
        createContext({
          ip: '203.0.113.10',
          body: {
            email: 'Ada@Example.COM',
            phone: '00 1 (415) 555-2671',
          },
        }),
      ),
    ).resolves.toBe(true);

    expect(rateLimit.consume).toHaveBeenCalledWith([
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
  });

  it.each(['IP', 'email', 'phone'])(
    'returns HTTP 429 with Retry-After when a register %s limit is exceeded',
    async () => {
      reflector.getAllAndOverride.mockReturnValue(REGISTER_RATE_LIMIT);
      rateLimit.consume.mockResolvedValue({
        allowed: false,
        retryAfterSeconds: 120,
      });

      try {
        await guard.canActivate(
          createContext({
            ip: '203.0.113.10',
            body: {
              email: 'ada@example.com',
              phone: '+14155552671',
            },
          }),
        );
        throw new Error('expected rate limit rejection');
      } catch (error: unknown) {
        expect(error).toBeInstanceOf(HttpException);
        expect((error as HttpException).getStatus()).toBe(
          HttpStatus.TOO_MANY_REQUESTS,
        );
        expect((error as HttpException).message).toBe(
          RATE_LIMIT_EXCEEDED_MESSAGE,
        );
      }

      expect(responseHeaders['Retry-After']).toBe('120');
      expect(rateLimit.consume).toHaveBeenCalledTimes(1);
    },
  );

  it('allows login below limits and normalizes email/phone identifiers', async () => {
    reflector.getAllAndOverride.mockReturnValue(LOGIN_RATE_LIMIT);

    await expect(
      guard.canActivate(
        createContext({
          ip: '198.51.100.20',
          body: { identifier: '  Ada@Example.COM ' },
        }),
      ),
    ).resolves.toBe(true);

    expect(rateLimit.consume).toHaveBeenCalledWith([
      {
        name: 'login-ip',
        identity: '198.51.100.20',
        limit: 10,
        windowSeconds: 900,
      },
      {
        name: 'login-identifier',
        identity: 'ada@example.com',
        limit: 5,
        windowSeconds: 900,
      },
    ]);

    rateLimit.consume.mockClear();

    await expect(
      guard.canActivate(
        createContext({
          ip: '198.51.100.20',
          body: { identifier: '00 1 (415) 555-2671' },
        }),
      ),
    ).resolves.toBe(true);

    expect(rateLimit.consume).toHaveBeenCalledWith([
      {
        name: 'login-ip',
        identity: '198.51.100.20',
        limit: 10,
        windowSeconds: 900,
      },
      {
        name: 'login-identifier',
        identity: '+14155552671',
        limit: 5,
        windowSeconds: 900,
      },
    ]);
  });

  it('enforces login IP and identifier limits with HTTP 429', async () => {
    reflector.getAllAndOverride.mockReturnValue(LOGIN_RATE_LIMIT);
    rateLimit.consume.mockResolvedValue({
      allowed: false,
      retryAfterSeconds: 45,
    });

    try {
      await guard.canActivate(
        createContext({
          ip: '198.51.100.20',
          body: { identifier: 'ada@example.com' },
        }),
      );
      throw new Error('expected rate limit rejection');
    } catch (error: unknown) {
      expect((error as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    expect(responseHeaders['Retry-After']).toBe('45');
  });

  it('fails closed with HTTP 503 when Redis is unavailable', async () => {
    reflector.getAllAndOverride.mockReturnValue(LOGIN_RATE_LIMIT);
    rateLimit.consume.mockRejectedValue(new Error('Redis connection lost'));

    try {
      await guard.canActivate(
        createContext({
          ip: '198.51.100.20',
          body: { identifier: 'ada@example.com' },
        }),
      );
      throw new Error('expected fail-closed rejection');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect((error as ServiceUnavailableException).message).toBe(
        RATE_LIMIT_UNAVAILABLE_MESSAGE,
      );
      expect((error as ServiceUnavailableException).getStatus()).toBe(
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  });

  function createContext(input: {
    ip?: string;
    body?: Record<string, unknown>;
  }): ExecutionContext {
    return {
      getHandler: () => jest.fn(),
      getClass: () => AuthController,
      switchToHttp: () => ({
        getRequest: () => ({
          ip: input.ip,
          body: input.body,
        }),
        getResponse: () => ({
          setHeader: (name: string, value: string) => {
            responseHeaders[name] = value;
          },
        }),
      }),
    } as unknown as ExecutionContext;
  }
});
