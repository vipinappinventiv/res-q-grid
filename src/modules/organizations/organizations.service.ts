import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, ne } from 'drizzle-orm';
import {
  ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
  ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
  ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_LOCATION_UPDATE_EMPTY_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../constants/messages.constants';
import type { Database } from '../../database/database.service';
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
  hasOrganizationLocationUpdate,
  type UpdateOrganizationLocationDto,
} from './dto/update-organization-location.dto';
import {
  ORGANIZATION_ACTIONS,
  canPerformOrganizationAction,
} from './organization-authorization';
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
  updatedAt: Date;
}

export interface CreateOrganizationLocationResult {
  location: CreatedOrganizationLocation;
}

export type OrganizationLocationItem = CreatedOrganizationLocation;

export interface OrganizationLocationsListResult {
  items: OrganizationLocationItem[];
}

export interface OrganizationLocationResult {
  location: OrganizationLocationItem;
}

type OrganizationsTx = Parameters<Parameters<Database['transaction']>[0]>[0];

const organizationLocationSelect = {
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
  updatedAt: organizationLocations.updatedAt,
} as const;

export type OrganizationDetailViewerAccess = 'MEMBER' | 'PUBLIC';

export type OrganizationDetailVerificationBadge = 'VERIFIED' | 'UNVERIFIED';

export interface OrganizationDetailOrganization {
  id: string;
  name: string;
  type: OrganizationType;
  capability: OrganizationCapability;
  verificationBadge: OrganizationDetailVerificationBadge;
}

export interface OrganizationDetailLocation {
  id: string;
  label: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  country: string;
  postalCode: string;
}

export interface OrganizationDetailResult {
  organization: OrganizationDetailOrganization;
  selectedLocation: OrganizationDetailLocation | null;
  otherLocations: OrganizationDetailLocation[];
  viewerAccess: OrganizationDetailViewerAccess;
}

interface ActiveLocationRow {
  id: string;
  name: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  isPrimary: boolean;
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
   * Returns organization details for an ACTIVE member (any org status/type)
   * or for public discovery of ACTIVE non-HOUSEHOLD organizations.
   * Inaccessible orgs/locations are indistinguishable 404s.
   */
  async getDetail(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    locationId?: string,
  ): Promise<OrganizationDetailResult> {
    const [organization] = await this.database.db
      .select({
        id: organizations.id,
        name: organizations.name,
        type: organizations.type,
        capability: organizations.capability,
        status: organizations.status,
        approvedAt: organizations.approvedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    if (organization === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    const [membershipRow, activeLocations] = await Promise.all([
      this.database.db
        .select({ id: memberships.id })
        .from(memberships)
        .where(
          and(
            eq(memberships.userId, auth.userId),
            eq(memberships.organizationId, organizationId),
            eq(memberships.status, 'ACTIVE'),
          ),
        )
        .limit(1)
        .then((rows) => rows[0]),
      this.database.db
        .select({
          id: organizationLocations.id,
          name: organizationLocations.name,
          addressLine1: organizationLocations.addressLine1,
          addressLine2: organizationLocations.addressLine2,
          city: organizationLocations.city,
          state: organizationLocations.state,
          country: organizationLocations.country,
          postalCode: organizationLocations.postalCode,
          isPrimary: organizationLocations.isPrimary,
        })
        .from(organizationLocations)
        .where(
          and(
            eq(organizationLocations.organizationId, organizationId),
            eq(organizationLocations.status, 'ACTIVE'),
          ),
        )
        .orderBy(
          desc(organizationLocations.isPrimary),
          asc(organizationLocations.createdAt),
          asc(organizationLocations.id),
        ),
    ]);

    const isMember = membershipRow !== undefined;

    if (!isMember) {
      if (
        organization.status !== 'ACTIVE' ||
        organization.type === 'HOUSEHOLD'
      ) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }
    }

    const selectedLocationRow = selectActiveLocation(
      activeLocations,
      locationId,
    );

    return {
      organization: {
        id: organization.id,
        name: organization.name,
        type: organization.type,
        capability: organization.capability,
        verificationBadge:
          organization.approvedAt === null ||
          organization.approvedAt === undefined
            ? 'UNVERIFIED'
            : 'VERIFIED',
      },
      selectedLocation:
        selectedLocationRow === null
          ? null
          : toDetailLocation(selectedLocationRow),
      otherLocations: activeLocations
        .filter((location) => location.id !== selectedLocationRow?.id)
        .map(toDetailLocation),
      viewerAccess: isMember ? 'MEMBER' : 'PUBLIC',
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
   *
   * Locks the organization row (SELECT … FOR UPDATE) so Super Admin
   * suspend/reject cannot race past a stale status read. Lock order matches
   * AdminOrganizationsService (organization only).
   */
  async createLocation(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    dto: CreateOrganizationLocationDto,
  ): Promise<CreateOrganizationLocationResult> {
    return this.database.db.transaction(async (tx) => {
      const [organization] = await tx
        .select({
          id: organizations.id,
          status: organizations.status,
        })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1)
        .for('update');

      if (organization === undefined) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      const [activeMembership] = await tx
        .select({
          role: memberships.role,
        })
        .from(memberships)
        .where(
          and(
            eq(memberships.userId, auth.userId),
            eq(memberships.organizationId, organizationId),
            eq(memberships.status, 'ACTIVE'),
          ),
        )
        .limit(1);

      if (activeMembership === undefined) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      if (
        !canPerformOrganizationAction(
          activeMembership.role,
          ORGANIZATION_ACTIONS.CREATE_LOCATION,
        )
      ) {
        throw new ForbiddenException(ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE);
      }

      if (
        organization.status !== 'ACTIVE' &&
        organization.status !== 'PENDING_VERIFICATION'
      ) {
        throw new ConflictException(
          ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE,
        );
      }

      const existingPrimary = await tx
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

      const [location] = await tx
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
          updatedAt: organizationLocations.updatedAt,
        });

      if (location === undefined) {
        throw new Error('Organization location insert returned no row.');
      }

      return { location };
    });
  }

  /**
   * Lists ACTIVE locations for an organization the caller belongs to.
   * INACTIVE rows stay hidden. Ordering is primary first, then createdAt, then id.
   */
  async listLocations(
    auth: AuthenticatedSessionContext,
    organizationId: string,
  ): Promise<OrganizationLocationsListResult> {
    await this.requireActiveMemberOrganization(auth, organizationId);

    const items = await this.database.db
      .select(organizationLocationSelect)
      .from(organizationLocations)
      .where(
        and(
          eq(organizationLocations.organizationId, organizationId),
          eq(organizationLocations.status, 'ACTIVE'),
        ),
      )
      .orderBy(
        desc(organizationLocations.isPrimary),
        asc(organizationLocations.createdAt),
        asc(organizationLocations.id),
      );

    return { items };
  }

  /**
   * Returns one ACTIVE location that belongs to the requested organization.
   * Foreign, missing, and INACTIVE locations are opaque 404s.
   */
  async getLocation(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    locationId: string,
  ): Promise<OrganizationLocationResult> {
    await this.requireActiveMemberOrganization(auth, organizationId);

    const [location] = await this.database.db
      .select(organizationLocationSelect)
      .from(organizationLocations)
      .where(
        and(
          eq(organizationLocations.id, locationId),
          eq(organizationLocations.organizationId, organizationId),
          eq(organizationLocations.status, 'ACTIVE'),
        ),
      )
      .limit(1);

    if (location === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return { location };
  }

  /**
   * Partially updates an ACTIVE location. Organization row is locked first so
   * Super Admin suspend/reject cannot race past a stale status read.
   */
  async updateLocation(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    locationId: string,
    dto: UpdateOrganizationLocationDto,
  ): Promise<OrganizationLocationResult> {
    if (!hasOrganizationLocationUpdate(dto)) {
      throw new BadRequestException(ORGANIZATION_LOCATION_UPDATE_EMPTY_MESSAGE);
    }

    return this.database.db.transaction(async (tx) => {
      await this.lockManagedOrganization(
        tx,
        auth,
        organizationId,
        ORGANIZATION_ACTIONS.UPDATE_LOCATION,
      );
      const current = await this.lockActiveLocation(
        tx,
        organizationId,
        locationId,
      );

      const nextLatitude = dto.latitude ?? current.latitude;
      const nextLongitude = dto.longitude ?? current.longitude;
      const shouldUpdateGeography =
        dto.latitude !== undefined || dto.longitude !== undefined;

      const [location] = await tx
        .update(organizationLocations)
        .set({
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.addressLine1 !== undefined
            ? { addressLine1: dto.addressLine1 }
            : {}),
          ...(dto.addressLine2 !== undefined
            ? { addressLine2: dto.addressLine2 }
            : {}),
          ...(dto.city !== undefined ? { city: dto.city } : {}),
          ...(dto.state !== undefined ? { state: dto.state } : {}),
          ...(dto.postalCode !== undefined
            ? { postalCode: dto.postalCode }
            : {}),
          ...(dto.country !== undefined ? { country: dto.country } : {}),
          ...(shouldUpdateGeography
            ? {
                location: geographyPointFromCoordinates(
                  nextLongitude,
                  nextLatitude,
                ),
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(organizationLocations.id, locationId),
            eq(organizationLocations.organizationId, organizationId),
            eq(organizationLocations.status, 'ACTIVE'),
          ),
        )
        .returning(organizationLocationSelect);

      if (location === undefined) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      return { location };
    });
  }

  /**
   * Soft-deletes an ACTIVE location. The last remaining ACTIVE location cannot
   * be deleted. Deleting the primary location promotes the oldest remaining
   * ACTIVE location in the same transaction.
   */
  async deleteLocation(
    auth: AuthenticatedSessionContext,
    organizationId: string,
    locationId: string,
  ): Promise<OrganizationLocationResult> {
    return this.database.db.transaction(async (tx) => {
      await this.lockManagedOrganization(
        tx,
        auth,
        organizationId,
        ORGANIZATION_ACTIONS.DELETE_LOCATION,
      );
      const current = await this.lockActiveLocation(
        tx,
        organizationId,
        locationId,
      );

      const remaining = await tx
        .select({
          id: organizationLocations.id,
          createdAt: organizationLocations.createdAt,
        })
        .from(organizationLocations)
        .where(
          and(
            eq(organizationLocations.organizationId, organizationId),
            eq(organizationLocations.status, 'ACTIVE'),
            ne(organizationLocations.id, locationId),
          ),
        )
        .orderBy(asc(organizationLocations.id))
        .for('update');

      if (remaining.length === 0) {
        throw new ConflictException(
          ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
        );
      }

      const now = new Date();
      const [location] = await tx
        .update(organizationLocations)
        .set({
          status: 'INACTIVE',
          isPrimary: false,
          updatedAt: now,
        })
        .where(
          and(
            eq(organizationLocations.id, locationId),
            eq(organizationLocations.organizationId, organizationId),
            eq(organizationLocations.status, 'ACTIVE'),
          ),
        )
        .returning(organizationLocationSelect);

      if (location === undefined) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      if (current.isPrimary) {
        const replacement = [...remaining].sort(compareLocationsByAge)[0];
        if (replacement === undefined) {
          throw new ConflictException(
            ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
          );
        }

        await tx
          .update(organizationLocations)
          .set({
            isPrimary: true,
            updatedAt: now,
          })
          .where(
            and(
              eq(organizationLocations.id, replacement.id),
              eq(organizationLocations.organizationId, organizationId),
              eq(organizationLocations.status, 'ACTIVE'),
            ),
          );
      }

      return { location };
    });
  }

  private async requireActiveMemberOrganization(
    auth: AuthenticatedSessionContext,
    organizationId: string,
  ): Promise<void> {
    const [organization] = await this.database.db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    if (organization === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    const [membership] = await this.database.db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, auth.userId),
          eq(memberships.organizationId, organizationId),
          eq(memberships.status, 'ACTIVE'),
        ),
      )
      .limit(1);

    if (membership === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }
  }

  private async lockManagedOrganization(
    tx: OrganizationsTx,
    auth: AuthenticatedSessionContext,
    organizationId: string,
    action: (typeof ORGANIZATION_ACTIONS)[keyof typeof ORGANIZATION_ACTIONS],
  ): Promise<void> {
    const [organization] = await tx
      .select({
        id: organizations.id,
        status: organizations.status,
      })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1)
      .for('update');

    if (organization === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    const [activeMembership] = await tx
      .select({
        role: memberships.role,
      })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, auth.userId),
          eq(memberships.organizationId, organizationId),
          eq(memberships.status, 'ACTIVE'),
        ),
      )
      .limit(1);

    if (activeMembership === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    if (!canPerformOrganizationAction(activeMembership.role, action)) {
      throw new ForbiddenException(ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE);
    }

    if (
      organization.status !== 'ACTIVE' &&
      organization.status !== 'PENDING_VERIFICATION'
    ) {
      throw new ConflictException(
        ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE,
      );
    }
  }

  private async lockActiveLocation(
    tx: OrganizationsTx,
    organizationId: string,
    locationId: string,
  ): Promise<OrganizationLocationItem> {
    const [location] = await tx
      .select(organizationLocationSelect)
      .from(organizationLocations)
      .where(
        and(
          eq(organizationLocations.id, locationId),
          eq(organizationLocations.organizationId, organizationId),
        ),
      )
      .limit(1)
      .for('update');

    if (location === undefined || location.status !== 'ACTIVE') {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return location;
  }
}

function compareLocationsByAge(
  left: { id: string; createdAt: Date },
  right: { id: string; createdAt: Date },
): number {
  const createdDelta = left.createdAt.getTime() - right.createdAt.getTime();
  if (createdDelta !== 0) {
    return createdDelta;
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

/**
 * Explicit locationId must match an ACTIVE location for this org (404 otherwise).
 * When omitted: primary ACTIVE first (via query order), else deterministic first ACTIVE.
 */
function selectActiveLocation(
  activeLocations: ActiveLocationRow[],
  locationId: string | undefined,
): ActiveLocationRow | null {
  if (locationId !== undefined) {
    const match = activeLocations.find(
      (location) => location.id === locationId,
    );
    if (match === undefined) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }
    return match;
  }

  return activeLocations[0] ?? null;
}

function toDetailLocation(
  location: ActiveLocationRow,
): OrganizationDetailLocation {
  return {
    id: location.id,
    label: location.name,
    addressLine1: location.addressLine1,
    addressLine2: location.addressLine2,
    city: location.city,
    state: location.state,
    country: location.country,
    postalCode: location.postalCode,
  };
}
