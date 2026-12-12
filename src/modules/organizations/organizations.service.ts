import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import {
  ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../constants/messages.constants';
import {
  geographyPointFromCoordinates,
  latitudeFromGeography,
  longitudeFromGeography,
} from '../../database/geography-point';
import { DatabaseService } from '../../database/database.service';
import {
  memberships,
  organizationLocations,
  organizations,
} from '../../database/schema';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import type { CreateOrganizationDto } from './dto/create-organization.dto';
import type { CreateOrganizationLocationDto } from './dto/create-organization-location.dto';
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

export interface CreatedOrganizationLocation {
  id: string;
  organizationId: string;
  name: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  latitude: number;
  longitude: number;
  isPrimary: boolean;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: Date;
}

export interface CreateOrganizationLocationResult {
  location: CreatedOrganizationLocation;
}

const LOCATION_CREATE_ROLES: ReadonlySet<string> = new Set([
  'OWNER',
  'ADMIN',
  'MANAGER',
  'OPERATOR',
]);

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

  /**
   * Adds a location for an organization the caller can manage.
   * Does not change organization status or approval.
   */
  async createLocation(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    dto: CreateOrganizationLocationDto,
  ): Promise<CreateOrganizationLocationResult> {
    await this.assertCanManageOrganizationLocation(auth.userId, organizationId);

    const existingPrimary = await this.database.db
      .select({ id: organizationLocations.id })
      .from(organizationLocations)
      .where(
        and(
          eq(organizationLocations.organizationId, organizationId),
          eq(organizationLocations.isPrimary, true),
          eq(organizationLocations.status, 'ACTIVE'),
        ),
      )
      .limit(1);

    const isPrimary = existingPrimary[0] === undefined;

    const [location] = await this.database.db
      .insert(organizationLocations)
      .values({
        organizationId,
        name: dto.name,
        addressLine1: dto.addressLine1,
        addressLine2: dto.addressLine2 ?? null,
        city: dto.city,
        state: dto.state,
        postalCode: dto.postalCode,
        country: dto.country,
        location: geographyPointFromCoordinates(dto.longitude, dto.latitude),
        isPrimary,
        status: 'ACTIVE',
      })
      .returning({
        id: organizationLocations.id,
        organizationId: organizationLocations.organizationId,
        name: organizationLocations.name,
        addressLine1: organizationLocations.addressLine1,
        addressLine2: organizationLocations.addressLine2,
        city: organizationLocations.city,
        state: organizationLocations.state,
        postalCode: organizationLocations.postalCode,
        country: organizationLocations.country,
        latitude: latitudeFromGeography(organizationLocations.location),
        longitude: longitudeFromGeography(organizationLocations.location),
        isPrimary: organizationLocations.isPrimary,
        status: organizationLocations.status,
        createdAt: organizationLocations.createdAt,
      });

    if (location === undefined) {
      throw new Error('Organization location insert returned no row.');
    }

    return { location };
  }

  private async assertCanManageOrganizationLocation(
    userId: string,
    organizationId: string,
  ): Promise<void> {
    const organization = await this.database.db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    if (organization[0] === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    const membership = await this.database.db
      .select({
        role: memberships.role,
        status: memberships.status,
      })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, userId),
          eq(memberships.organizationId, organizationId),
          eq(memberships.status, 'ACTIVE'),
        ),
      )
      .limit(1);

    const activeMembership = membership[0];

    if (activeMembership === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    if (!LOCATION_CREATE_ROLES.has(activeMembership.role)) {
      throw new ForbiddenException(ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE);
    }
  }
}
