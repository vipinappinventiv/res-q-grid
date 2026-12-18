import {
  ExecutionContext,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { hashSessionToken } from '../../common/session/session-token';
import { SESSION_UNAUTHORIZED_MESSAGE } from '../../constants/messages.constants';
import { DatabaseService } from '../../database/database.service';
import {
  requireAuthenticatedSession,
  SessionAuthGuard,
} from './session-auth.guard';
import type {
  AuthenticatedSessionContext,
  RequestWithOptionalAuth,
} from './session-auth.types';

describe('SessionAuthGuard', () => {
  const sessionToken = 'opaque-session-token';
  const tokenHash = hashSessionToken(sessionToken);

  const activeUser = {
    sessionId: 'session-1',
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null as Date | null,
    userId: 'user-1',
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+14155552671',
    platformRole: 'USER' as const,
    status: 'ACTIVE' as const,
    otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  let rows: Array<typeof activeUser>;
  let selectShouldFail: boolean;
  let database: { db: { select: jest.Mock } };
  let guard: SessionAuthGuard;
  let request: Partial<RequestWithOptionalAuth>;

  beforeEach(() => {
    rows = [{ ...activeUser }];
    selectShouldFail = false;
    request = {
      headers: {
        authorization: `Bearer ${sessionToken}`,
      },
    };

    database = {
      db: {
        select: jest.fn(() => ({
          from: jest.fn(() => ({
            innerJoin: jest.fn(() => ({
              where: jest.fn(() => ({
                limit: jest.fn(() => {
                  if (selectShouldFail) {
                    return Promise.reject(new Error('database failed'));
                  }

                  return Promise.resolve(
                    rows.filter(() => true).map((row) => ({ ...row })),
                  );
                }),
              })),
            })),
          })),
        })),
      },
    };

    guard = new SessionAuthGuard(database as unknown as DatabaseService);
  });

  function createContext(authorization?: string): ExecutionContext {
    if (authorization === undefined) {
      delete request.headers!.authorization;
    } else {
      request.headers!.authorization = authorization;
    }

    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as ExecutionContext;
  }

  it('rejects a missing Authorization header', async () => {
    await expect(guard.canActivate(createContext())).rejects.toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      status: HttpStatus.UNAUTHORIZED,
    });
    expect(database.db.select).not.toHaveBeenCalled();
  });

  it('rejects a non-Bearer authorization scheme', async () => {
    await expect(
      guard.canActivate(createContext(`Basic ${sessionToken}`)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(database.db.select).not.toHaveBeenCalled();
  });

  it('rejects a malformed Bearer token', async () => {
    await expect(
      guard.canActivate(createContext('Bearer')),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      guard.canActivate(createContext(`Bearer ${sessionToken} extra`)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(database.db.select).not.toHaveBeenCalled();
  });

  it('rejects an unknown session token', async () => {
    rows = [];

    await expect(
      guard.canActivate(createContext(`Bearer ${sessionToken}`)),
    ).rejects.toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      status: HttpStatus.UNAUTHORIZED,
    });
    expect(database.db.select).toHaveBeenCalled();
  });

  it('rejects an expired session', async () => {
    rows = [
      {
        ...activeUser,
        expiresAt: new Date(Date.now() - 1_000),
      },
    ];

    await expect(
      guard.canActivate(createContext(`Bearer ${sessionToken}`)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a revoked session', async () => {
    rows = [
      {
        ...activeUser,
        revokedAt: new Date('2026-01-02T00:00:00.000Z'),
      },
    ];

    await expect(
      guard.canActivate(createContext(`Bearer ${sessionToken}`)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a suspended user', async () => {
    rows = [
      {
        ...activeUser,
        status: 'SUSPENDED',
      },
    ];

    await expect(
      guard.canActivate(createContext(`Bearer ${sessionToken}`)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('accepts a valid active session and attaches auth context', async () => {
    await expect(
      guard.canActivate(createContext(`Bearer ${sessionToken}`)),
    ).resolves.toBe(true);

    expect(request.auth).toEqual({
      userId: 'user-1',
      sessionId: 'session-1',
      user: {
        id: 'user-1',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: activeUser.otpVerifiedAt,
      },
    });
    expect(request.auth).not.toHaveProperty('tokenHash');
    expect(JSON.stringify(request.auth)).not.toContain('passwordHash');
    expect(JSON.stringify(request.auth)).not.toContain(tokenHash);
  });

  it('propagates database infrastructure failures instead of mapping them to 401', async () => {
    selectShouldFail = true;

    await expect(
      guard.canActivate(createContext(`Bearer ${sessionToken}`)),
    ).rejects.toThrow('database failed');
  });
});

describe('requireAuthenticatedSession (CurrentAuth)', () => {
  const auth: AuthenticatedSessionContext = {
    userId: 'user-1',
    sessionId: 'session-1',
    user: {
      id: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };

  it('returns the authenticated context when present', () => {
    expect(requireAuthenticatedSession({ auth })).toBe(auth);
  });

  it('rejects a missing authentication context with HTTP 401', () => {
    expect(() => requireAuthenticatedSession({})).toThrow(
      UnauthorizedException,
    );

    try {
      requireAuthenticatedSession({ auth: undefined });
      throw new Error('expected UnauthorizedException');
    } catch (error: unknown) {
      expect(error).toMatchObject({
        message: SESSION_UNAUTHORIZED_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });
    }
  });
});
