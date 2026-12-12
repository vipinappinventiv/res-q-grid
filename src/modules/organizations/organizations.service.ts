import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { memberships, organizations } from '../../database/schema';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import type { CreateOrganizationDto } from './dto/create-organization.dto';
import {
  PARTICIPATION_TYPES,
  resolveOrganizationCreation,
  type OrganizationCapability,
  type OrganizationStatus,
  type OrganizationType,
  type ParticipationTypeOption,
} from './organization-participation.catalog';

export interface OrganizationTypesResult {
  participationTypes: ParticipationTypeOption[];
}

export interface CreatedOrganization {
  id: string;
  name: string;
  type: OrganizationType;
  capability: OrganizationCapability;
  status: OrganizationStatus;
}

export interface CreatedMembership {
  id: string;
  role: 'OWNER';
  status: 'ACTIVE';
}

export interface CreateOrganizationResult {
  organization: CreatedOrganization;
  membership: CreatedMembership;
}

@Injectable()
export class OrganizationsService {
  constructor(private readonly database: DatabaseService) {}

  listTypes(): OrganizationTypesResult {
    return {
      participationTypes: PARTICIPATION_TYPES,
    };
  }

  /**
   * Creates the organization and the creator OWNER membership atomically.
   * Location setup is a separate API so a later location failure does not
   * undo this organization.
   */
  async create(
    auth: AuthenticatedSessionContext,
    dto: CreateOrganizationDto,
  ): Promise<CreateOrganizationResult> {
    const definition = resolveOrganizationCreation(dto.type);

    return this.database.db.transaction(async (tx) => {
      const [organization] = await tx
        .insert(organizations)
        .values({
          name: dto.name,
          type: definition.type,
          capability: definition.capability,
          status: definition.status,
          createdByUserId: auth.userId,
        })
        .returning({
          id: organizations.id,
          name: organizations.name,
          type: organizations.type,
          capability: organizations.capability,
          status: organizations.status,
        });

      if (organization === undefined) {
        throw new Error('Organization insert returned no row.');
      }

      const [membership] = await tx
        .insert(memberships)
        .values({
          userId: auth.userId,
          organizationId: organization.id,
          role: 'OWNER',
          status: 'ACTIVE',
        })
        .returning({
          id: memberships.id,
          role: memberships.role,
          status: memberships.status,
        });

      if (membership === undefined) {
        throw new Error('Membership insert returned no row.');
      }

      return {
        organization,
        membership: {
          id: membership.id,
          role: 'OWNER',
          status: 'ACTIVE',
        },
      };
    });
  }
}
