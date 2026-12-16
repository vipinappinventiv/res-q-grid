import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import {
  RATE_LIMIT_CHECK_FAILED_LOG,
  RATE_LIMIT_EXCEEDED_MESSAGE,
  RATE_LIMIT_UNAVAILABLE_MESSAGE,
} from '../../constants/messages.constants';
import { RATE_LIMIT_METADATA_KEY } from './rate-limit.constants';
import { RateLimitService } from './rate-limit.service';
import {
  RateLimitSourceType,
  type RateLimitBucket,
  type RateLimitOptions,
  type RateLimitPolicy,
} from './rate-limit.types';
import { normalizeRateLimitIdentity } from './rate-limit.utils';

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rateLimit: RateLimitService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RateLimitGuard.name);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<
      RateLimitOptions | undefined
    >(RATE_LIMIT_METADATA_KEY, [context.getHandler(), context.getClass()]);

    if (options === undefined) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const buckets = resolveBuckets(request, options.policies);

    let decision;
    try {
      decision = await this.rateLimit.consume(buckets);
    } catch (error: unknown) {
      this.logger.error(
        {
          err: {
            name: error instanceof Error ? error.name : 'Error',
            message: error instanceof Error ? error.message : 'unknown',
          },
        },
        RATE_LIMIT_CHECK_FAILED_LOG,
      );
      throw new ServiceUnavailableException(RATE_LIMIT_UNAVAILABLE_MESSAGE);
    }

    if (decision.allowed) {
      return true;
    }

    const response = context.switchToHttp().getResponse<Response>();
    response.setHeader('Retry-After', String(decision.retryAfterSeconds));

    throw new HttpException(
      RATE_LIMIT_EXCEEDED_MESSAGE,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

function resolveBuckets(
  request: Request,
  policies: RateLimitPolicy[],
): RateLimitBucket[] {
  return policies.map((policy) => ({
    name: policy.name,
    identity: resolveIdentity(request, policy),
    limit: policy.limit,
    windowSeconds: policy.windowSeconds,
  }));
}

function resolveIdentity(request: Request, policy: RateLimitPolicy): string {
  const source = policy.source;

  if (source.type === RateLimitSourceType.IP) {
    const ip = typeof request.ip === 'string' ? request.ip.trim() : '';

    if (ip === '') {
      throw new ServiceUnavailableException(RATE_LIMIT_UNAVAILABLE_MESSAGE);
    }

    return ip;
  }

  if (source.type === RateLimitSourceType.AUTH_USER) {
    const userId = readAuthUserId(request);

    if (userId === undefined) {
      throw new UnauthorizedException();
    }

    return userId;
  }

  const raw = readBodyField(request.body, source.field);

  if (typeof raw !== 'string') {
    throw new BadRequestException();
  }

  const identity = normalizeRateLimitIdentity(raw);

  if (identity === '') {
    throw new BadRequestException();
  }

  return identity;
}

function readAuthUserId(request: Request): string | undefined {
  const auth = (request as Request & { auth?: { userId?: unknown } }).auth;

  if (
    auth !== undefined &&
    typeof auth.userId === 'string' &&
    auth.userId.trim() !== ''
  ) {
    return auth.userId;
  }

  return undefined;
}

function readBodyField(body: unknown, field: string): unknown {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return undefined;
  }

  if (!Object.prototype.hasOwnProperty.call(body, field)) {
    return undefined;
  }

  return (body as Record<string, unknown>)[field];
}
