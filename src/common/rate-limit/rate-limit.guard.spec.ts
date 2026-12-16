import {
  BadRequestException,
  ExecutionContext,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PinoLogger } from 'nestjs-pino';
import {
  RATE_LIMIT_EXCEEDED_MESSAGE,
  RATE_LIMIT_UNAVAILABLE_MESSAGE,
} from '../../constants/messages.constants';
import { RATE_LIMIT_METADATA_KEY } from './rate-limit.constants';
import { RateLimit } from './rate-limit.decorator';
import { RateLimitGuard } from './rate-limit.guard';
import { RateLimitService } from './rate-limit.service';
import { RateLimitSourceType, type RateLimitOptions } from './rate-limit.types';

describe('RateLimit decorator', () => {
  it('rejects invalid policy configuration at decoration time', () => {
    expect(() =>
      RateLimit({
        policies: [
          {
            name: 'bad',
            source: { type: RateLimitSourceType.IP },
            limit: 0,
            windowSeconds: 60,
          },
        ],
      }),
    ).toThrow(/RateLimit/);
  });
});

describe('RateLimitGuard', () => {
  let reflector: { getAllAndOverride: jest.Mock };
  let rateLimit: { consume: jest.Mock };
  let logger: { setContext: jest.Mock; error: jest.Mock };
  let guard: RateLimitGuard;
  let responseHeaders: Record<string, string>;

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn(),
    };
    rateLimit = {
      consume: jest.fn(),
    };
    logger = {
      setContext: jest.fn(),
      error: jest.fn(),
    };
    responseHeaders = {};
    guard = new RateLimitGuard(
      reflector as unknown as Reflector,
      rateLimit as unknown as RateLimitService,
      logger as unknown as PinoLogger,
    );
  });

  it('allows the request when no rate-limit metadata exists', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    await expect(guard.canActivate(createContext({}))).resolves.toBe(true);
    expect(rateLimit.consume).not.toHaveBeenCalled();
  });

  it('resolves IP, BODY_FIELD, and AUTH_USER identities', async () => {
    const options: RateLimitOptions = {
      policies: [
        {
          name: 'by-ip',
          source: { type: RateLimitSourceType.IP },
          limit: 10,
          windowSeconds: 60,
        },
        {
          name: 'by-identifier',
          source: { type: RateLimitSourceType.BODY_FIELD, field: 'identifier' },
          limit: 10,
          windowSeconds: 60,
        },
        {
          name: 'by-user',
          source: { type: RateLimitSourceType.AUTH_USER },
          limit: 10,
          windowSeconds: 60,
        },
      ],
    };
    reflector.getAllAndOverride.mockReturnValue(options);
    rateLimit.consume.mockResolvedValue({ allowed: true });

    await expect(
      guard.canActivate(
        createContext({
          ip: '198.51.100.20',
          body: { identifier: '  User@Example.COM ' },
          auth: { userId: 'user-42' },
        }),
      ),
    ).resolves.toBe(true);

    expect(rateLimit.consume).toHaveBeenCalledWith([
      {
        name: 'by-ip',
        identity: '198.51.100.20',
        limit: 10,
        windowSeconds: 60,
      },
      {
        name: 'by-identifier',
        identity: 'user@example.com',
        limit: 10,
        windowSeconds: 60,
      },
      {
        name: 'by-user',
        identity: 'user-42',
        limit: 10,
        windowSeconds: 60,
      },
    ]);
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(
      RATE_LIMIT_METADATA_KEY,
      expect.any(Array),
    );
  });

  it('fails safely when a BODY_FIELD identity is missing', async () => {
    reflector.getAllAndOverride.mockReturnValue({
      policies: [
        {
          name: 'by-identifier',
          source: { type: RateLimitSourceType.BODY_FIELD, field: 'identifier' },
          limit: 5,
          windowSeconds: 60,
        },
      ],
    });

    await expect(
      guard.canActivate(createContext({ ip: '1.1.1.1', body: {} })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(rateLimit.consume).not.toHaveBeenCalled();
  });

  it('fails safely when AUTH_USER identity is missing', async () => {
    reflector.getAllAndOverride.mockReturnValue({
      policies: [
        {
          name: 'by-user',
          source: { type: RateLimitSourceType.AUTH_USER },
          limit: 5,
          windowSeconds: 60,
        },
      ],
    });

    await expect(
      guard.canActivate(createContext({ ip: '1.1.1.1' })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(rateLimit.consume).not.toHaveBeenCalled();
  });

  it('fails safely when IP identity is missing', async () => {
    reflector.getAllAndOverride.mockReturnValue({
      policies: [
        {
          name: 'by-ip',
          source: { type: RateLimitSourceType.IP },
          limit: 5,
          windowSeconds: 60,
        },
      ],
    });

    await expect(
      guard.canActivate(createContext({ ip: '   ' })),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(rateLimit.consume).not.toHaveBeenCalled();
  });

  it('returns 429 with Retry-After when a limit is exceeded', async () => {
    reflector.getAllAndOverride.mockReturnValue({
      policies: [
        {
          name: 'by-ip',
          source: { type: RateLimitSourceType.IP },
          limit: 1,
          windowSeconds: 60,
        },
      ],
    });
    rateLimit.consume.mockResolvedValue({
      allowed: false,
      retryAfterSeconds: 42,
    });

    const context = createContext({ ip: '203.0.113.9' });

    try {
      await guard.canActivate(context);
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

    expect(responseHeaders['Retry-After']).toBe('42');
  });

  it('fails closed with 503 when Redis is unavailable', async () => {
    reflector.getAllAndOverride.mockReturnValue({
      policies: [
        {
          name: 'by-ip',
          source: { type: RateLimitSourceType.IP },
          limit: 1,
          windowSeconds: 60,
        },
      ],
    });
    rateLimit.consume.mockRejectedValue(new Error('Redis connection lost'));

    try {
      await guard.canActivate(createContext({ ip: '203.0.113.9' }));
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

    expect(logger.error).toHaveBeenCalled();
  });

  it('does not report Redis errors as 429', async () => {
    reflector.getAllAndOverride.mockReturnValue({
      policies: [
        {
          name: 'by-ip',
          source: { type: RateLimitSourceType.IP },
          limit: 1,
          windowSeconds: 60,
        },
      ],
    });
    rateLimit.consume.mockRejectedValue(new Error('EVAL failed'));

    try {
      await guard.canActivate(createContext({ ip: '203.0.113.9' }));
      throw new Error('expected fail-closed rejection');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect((error as ServiceUnavailableException).getStatus()).toBe(
        HttpStatus.SERVICE_UNAVAILABLE,
      );
      expect((error as ServiceUnavailableException).getStatus()).not.toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  });

  function createContext(input: {
    ip?: string;
    body?: Record<string, unknown>;
    auth?: { userId: string };
  }): ExecutionContext {
    const request = {
      ip: input.ip,
      body: input.body,
      auth: input.auth,
    };

    return {
      getHandler: () => jest.fn(),
      getClass: () => class TestController {},
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({
          setHeader: (name: string, value: string) => {
            responseHeaders[name] = value;
          },
        }),
      }),
    } as unknown as ExecutionContext;
  }
});
