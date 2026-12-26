import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ORGANIZATION_NOT_FOUND_MESSAGE } from '../../../constants/messages.constants';
import type {
  DatabaseExecutor,
  DatabaseTransaction,
} from '../../../database/database.service';
import {
  MembershipRepository,
  type ActiveMembershipRecord,
} from '../../../database/repositories/membership.repository';
import {
  OrganizationRepository,
  type OrganizationRecord,
} from '../../../database/repositories/organization.repository';
import {
  canPerformOrganizationAction,
  type OrganizationAction,
} from '../organization-authorization';
import type {
  OrganizationCapability,
  OrganizationStatus,
} from '../organization-participation.catalog';

export interface OrganizationMemberContext {
  organization: OrganizationRecord;
  membership: ActiveMembershipRecord;
}

/** Any organization to check, including one the caller is not a member of. */
export type OrganizationSubject = Pick<
  OrganizationMemberContext,
  'organization'
>;

/**
 * Organization access checks shared by feature modules. A missing
 * organization and a non-member caller are the same opaque 404.
 */
@Injectable()
export class OrganizationAccessService {
  constructor(
    private readonly organizationRepository: OrganizationRepository,
    private readonly membershipRepository: MembershipRepository,
  ) {}

  async requireActiveMember(
    executor: DatabaseExecutor,
    userId: string,
    organizationId: string,
  ): Promise<OrganizationMemberContext> {
    const organization = await this.organizationRepository.findById(
      executor,
      organizationId,
    );
    if (organization === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    const membership = await this.membershipRepository.findActive(
      executor,
      userId,
      organizationId,
    );
    return withMembership(organization, membership);
  }

  /**
   * Locks the organization row, then reads the caller's membership, locking
   * it too when `lockMembership` is set. Lock order is always organization
   * first.
   */
  async lockActiveMember(
    tx: DatabaseTransaction,
    userId: string,
    organizationId: string,
    options: { lockMembership?: boolean } = {},
  ): Promise<OrganizationMemberContext> {
    const organization = await this.organizationRepository.lockById(
      tx,
      organizationId,
    );
    if (organization === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    const membership = options.lockMembership
      ? await this.membershipRepository.lockActive(tx, userId, organizationId)
      : await this.membershipRepository.findActive(tx, userId, organizationId);
    return withMembership(organization, membership);
  }

  requireAction(
    context: OrganizationMemberContext,
    action: OrganizationAction,
    forbiddenMessage: string,
  ): void {
    if (!canPerformOrganizationAction(context.membership.role, action)) {
      throw new ForbiddenException(forbiddenMessage);
    }
  }

  requireStatus(
    { organization }: OrganizationSubject,
    allowedStatuses: readonly OrganizationStatus[],
    conflictMessage: string,
  ): void {
    if (!allowedStatuses.includes(organization.status)) {
      throw new ConflictException(conflictMessage);
    }
  }

  requireCapability(
    { organization }: OrganizationSubject,
    capability: OrganizationCapability,
    forbiddenMessage: string,
  ): void {
    if (organization.capability !== capability) {
      throw new ForbiddenException(forbiddenMessage);
    }
  }
}

function withMembership(
  organization: OrganizationRecord,
  membership: ActiveMembershipRecord | undefined,
): OrganizationMemberContext {
  if (membership === undefined) {
    throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
  }
  return { organization, membership };
}
