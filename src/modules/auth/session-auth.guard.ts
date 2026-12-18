import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { hashSessionToken } from '../../common/session/session-token';
import { SESSION_UNAUTHORIZED_MESSAGE } from '../../constants/messages.constants';
import { DatabaseService } from '../../database/database.service';
import { sessions, users } from '../../database/schema';
import type {
  AuthenticatedSessionContext,
  RequestWithOptionalAuth,
} from './session-auth.types';

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly database: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<RequestWithOptionalAuth>();
    const token = extractBearerToken(request.headers.authorization);

    if (token === undefined) {
      throw new UnauthorizedException(SESSION_UNAUTHORIZED_MESSAGE);
    }

    const tokenHash = hashSessionToken(token);
    const now = new Date();

    const found = await this.database.db
      .select({
        sessionId: sessions.id,
        expiresAt: sessions.expiresAt,
        revokedAt: sessions.revokedAt,
        userId: users.id,
        fullName: users.fullName,
        email: users.email,
        phone: users.phone,
        platformRole: users.platformRole,
        status: users.status,
        otpVerifiedAt: users.otpVerifiedAt,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);

    const row = found[0];

    if (
      row === undefined ||
      row.revokedAt !== null ||
      row.expiresAt.getTime() <= now.getTime() ||
      row.status === 'SUSPENDED'
    ) {
      throw new UnauthorizedException(SESSION_UNAUTHORIZED_MESSAGE);
    }

    request.auth = {
      userId: row.userId,
      sessionId: row.sessionId,
      user: {
        id: row.userId,
        fullName: row.fullName,
        email: row.email,
        phone: row.phone,
        platformRole: row.platformRole,
        status: row.status,
        otpVerifiedAt: row.otpVerifiedAt,
      },
    };

    return true;
  }
}

/**
 * Injects the authenticated session context set by SessionAuthGuard.
 * Return type stays non-optional for controllers that use `@UseGuards(SessionAuthGuard)`.
 * If `request.auth` is missing (guard omitted or mis-ordered), rejects with 401
 * instead of returning an unsafe undefined value.
 */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedSessionContext => {
    const request = context
      .switchToHttp()
      .getRequest<RequestWithOptionalAuth>();
    return requireAuthenticatedSession(request);
  },
);

/** Resolves auth for CurrentAuth; exported for unit tests. */
export function requireAuthenticatedSession(
  request: Pick<RequestWithOptionalAuth, 'auth'>,
): AuthenticatedSessionContext {
  if (request.auth === undefined) {
    throw new UnauthorizedException(SESSION_UNAUTHORIZED_MESSAGE);
  }
  return request.auth;
}

function extractBearerToken(authorization: unknown): string | undefined {
  if (typeof authorization !== 'string') {
    return undefined;
  }

  const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization);
  return match?.[1];
}
