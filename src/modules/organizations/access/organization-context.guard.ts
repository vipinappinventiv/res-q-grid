import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  ParseUUIDPipe,
  createParamDecorator,
} from '@nestjs/common';
import { ORGANIZATION_ID_HEADER } from '../../../constants/http.constants';
import {
  ORGANIZATION_ID_HEADER_INVALID_MESSAGE,
  ORGANIZATION_ID_HEADER_REQUIRED_MESSAGE,
} from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import { requireAuthenticatedSession } from '../../auth/session-auth.guard';
import type { RequestWithOptionalAuth } from '../../auth/session-auth.types';
import {
  OrganizationAccessService,
  type OrganizationMemberContext,
} from './organization-access.service';

/**
 * Incoming HTTP request that may carry the organization context after
 * OrganizationContextGuard runs.
 */
export type RequestWithOptionalOrganizationContext = RequestWithOptionalAuth & {
  organizationContext?: OrganizationMemberContext;
};

/** Same UUID rule as the `:organizationId` route parameters. */
const organizationIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new BadRequestException(ORGANIZATION_ID_HEADER_INVALID_MESSAGE),
});

/**
 * Resolves the caller's ACTIVE membership in the organization named by the
 * `X-Organization-Id` header and attaches it as `request.organizationContext`.
 * Must run after SessionAuthGuard. A missing organization and a non-member
 * caller are the same opaque 404. Organization status, capability and role
 * are checked by the feature, not here.
 */
@Injectable()
export class OrganizationContextGuard implements CanActivate {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationAccess: OrganizationAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<RequestWithOptionalOrganizationContext>();
    const auth = requireAuthenticatedSession(request);
    const organizationId = await readOrganizationId(
      request.headers[ORGANIZATION_ID_HEADER],
    );

    request.organizationContext =
      await this.organizationAccess.requireActiveMember(
        this.database.db,
        auth.userId,
        organizationId,
      );

    return true;
  }
}

/**
 * Injects the organization context set by OrganizationContextGuard.
 * Return type stays non-optional for handlers that use the guard.
 */
export const CurrentOrganization = createParamDecorator(
  (_data: unknown, context: ExecutionContext): OrganizationMemberContext => {
    const request = context
      .switchToHttp()
      .getRequest<RequestWithOptionalOrganizationContext>();
    return requireOrganizationContext(request);
  },
);

/**
 * Resolves the context for CurrentOrganization; exported for unit tests.
 * A missing context means the guard was omitted or mis-ordered, which is a
 * server bug rather than a client error.
 */
export function requireOrganizationContext(
  request: Pick<RequestWithOptionalOrganizationContext, 'organizationContext'>,
): OrganizationMemberContext {
  if (request.organizationContext === undefined) {
    throw new Error(
      'OrganizationContextGuard must run before @CurrentOrganization().',
    );
  }
  return request.organizationContext;
}

async function readOrganizationId(
  header: string | string[] | undefined,
): Promise<string> {
  if (header === undefined || header === '') {
    throw new BadRequestException(ORGANIZATION_ID_HEADER_REQUIRED_MESSAGE);
  }
  if (Array.isArray(header)) {
    throw new BadRequestException(ORGANIZATION_ID_HEADER_INVALID_MESSAGE);
  }
  return organizationIdPipe.transform(header, { type: 'custom' });
}
