import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  SESSION_UNAUTHORIZED_MESSAGE,
  SUPER_ADMIN_FORBIDDEN_MESSAGE,
} from '../../constants/messages.constants';
import type { AuthenticatedSessionContext } from './session-auth.types';

/**
 * Requires SessionAuthGuard to have already attached `request.auth`.
 * Allows only platformRole === SUPER_ADMIN; does not re-query the database.
 */
@Injectable()
export class SuperAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<{ auth?: AuthenticatedSessionContext }>();
    const auth = request.auth;

    if (auth === undefined || auth.user === undefined) {
      throw new UnauthorizedException(SESSION_UNAUTHORIZED_MESSAGE);
    }

    if (auth.user.platformRole !== 'SUPER_ADMIN') {
      throw new ForbiddenException(SUPER_ADMIN_FORBIDDEN_MESSAGE);
    }

    return true;
  }
}
