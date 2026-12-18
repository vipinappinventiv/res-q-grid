import {
  ExecutionContext,
  ForbiddenException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import {
  SESSION_UNAUTHORIZED_MESSAGE,
  SUPER_ADMIN_FORBIDDEN_MESSAGE,
} from '../../constants/messages.constants';
import type { AuthenticatedSessionContext } from './session-auth.types';
import { SuperAdminGuard } from './super-admin.guard';

describe('SuperAdminGuard', () => {
  const guard = new SuperAdminGuard();

  function createContext(
    auth: AuthenticatedSessionContext | undefined,
  ): ExecutionContext {
    const request: { auth?: AuthenticatedSessionContext } = {};
    if (auth !== undefined) {
      request.auth = auth;
    }

    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as ExecutionContext;
  }

  function authContext(
    platformRole: 'USER' | 'SUPER_ADMIN',
  ): AuthenticatedSessionContext {
    return {
      userId: 'user-1',
      sessionId: 'session-1',
      user: {
        id: 'user-1',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole,
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };
  }

  it('allows a SUPER_ADMIN authenticated context', () => {
    expect(guard.canActivate(createContext(authContext('SUPER_ADMIN')))).toBe(
      true,
    );
  });

  it('rejects a USER with HTTP 403', () => {
    expect(() => guard.canActivate(createContext(authContext('USER')))).toThrow(
      ForbiddenException,
    );

    try {
      guard.canActivate(createContext(authContext('USER')));
    } catch (error: unknown) {
      expect(error).toMatchObject({
        message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
        status: HttpStatus.FORBIDDEN,
      });
    }
  });

  it('rejects a missing authentication context safely', () => {
    expect(() => guard.canActivate(createContext(undefined))).toThrow(
      UnauthorizedException,
    );

    try {
      guard.canActivate(createContext(undefined));
    } catch (error: unknown) {
      expect(error).toMatchObject({
        message: SESSION_UNAUTHORIZED_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });
    }
  });
});
