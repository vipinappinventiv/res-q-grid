import { NotFoundException } from '@nestjs/common';
import { eq, inArray, or } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import { ORGANIZATION_NOT_FOUND_MESSAGE } from '../../constants/messages.constants';
import { geographyPointFromCoordinates } from '../../database/geography-point';
import * as schema from '../../database/schema';
import {
  memberships,
  organizationLocations,
  organizations,
  users,
} from '../../database/schema';
import type { DatabaseService } from '../../database/database.service';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { OrganizationsService } from './organizations.service';

/**
 * Live PostgreSQL + PostGIS integration tests for organization detail
 * ownership and location selection.
 */
const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';

const IDS = {
  memberUser: '0c111111-1111-4111-8111-111111111111',
  publicUser: '0c111111-1111-4111-8111-111111111112',
  activeNgo: '0c222222-2222-4222-8222-222222222222',
  activeNgoPrimary: '0c222222-2222-4222-8222-222222222201',
  activeNgoSecondary: '0c222222-2222-4222-8222-222222222202',
  activeNgoInactive: '0c222222-2222-4222-8222-222222222203',
  pendingNgo: '0c333333-3333-4333-8333-333333333333',
  pendingNgoLoc: '0c333333-3333-4333-8333-333333333301',
  household: '0c444444-4444-4444-8444-444444444444',
  householdLoc: '0c444444-4444-4444-8444-444444444401',
  noPrimaryNgo: '0c555555-5555-4555-8555-555555555555',
  noPrimaryLocA: '0c555555-5555-4555-8555-555555555501',
  noPrimaryLocB: '0c555555-5555-4555-8555-555555555502',
  noLocationsNgo: '0c666666-6666-4666-8666-666666666666',
  foreignOrg: '0c777777-7777-4777-8777-777777777777',
  foreignLoc: '0c777777-7777-4777-8777-777777777701',
} as const;

const ORG_IDS = [
  IDS.activeNgo,
  IDS.pendingNgo,
  IDS.household,
  IDS.noPrimaryNgo,
  IDS.noLocationsNgo,
  IDS.foreignOrg,
] as const;

const USER_EMAIL_MEMBER = 'org-detail-member@resqgrid.test';
const USER_EMAIL_PUBLIC = 'org-detail-public@resqgrid.test';
const USER_PHONE_MEMBER = '+919998000111';
const USER_PHONE_PUBLIC = '+919998000112';

describe('OrganizationsService getDetail PostgreSQL/PostGIS integration', () => {
  let client: Sql;
  let db: PostgresJsDatabase<typeof schema>;
  let service: OrganizationsService;

  const memberAuth = authContext(IDS.memberUser);
  const publicAuth = authContext(IDS.publicUser);

  beforeAll(async () => {
    client = postgres(DATABASE_URL, { max: 5 });
    db = drizzle(client, { schema });

    await client`SELECT 1`;
    await client`CREATE EXTENSION IF NOT EXISTS postgis`;

    service = new OrganizationsService({ db } as unknown as DatabaseService);

    await cleanupDetailIntegrationData(db);
    await seedDetailIntegrationData(db);
  }, 60_000);

  afterAll(async () => {
    if (db) {
      await cleanupDetailIntegrationData(db);
    }
    if (client) {
      await client.end({ timeout: 5 });
    }
  }, 60_000);

  it('lets an ACTIVE member access PENDING_VERIFICATION and HOUSEHOLD orgs', async () => {
    const pending = await service.getDetail(memberAuth, IDS.pendingNgo);
    expect(pending.viewerAccess).toBe('MEMBER');
    expect(pending.organization.id).toBe(IDS.pendingNgo);

    const household = await service.getDetail(memberAuth, IDS.household);
    expect(household.viewerAccess).toBe('MEMBER');
    expect(household.organization.type).toBe('HOUSEHOLD');
  });

  it('lets a non-member access an ACTIVE non-HOUSEHOLD organization', async () => {
    const result = await service.getDetail(publicAuth, IDS.activeNgo);

    expect(result.viewerAccess).toBe('PUBLIC');
    expect(result.organization.id).toBe(IDS.activeNgo);
    expect(result.organization.verificationBadge).toBe('VERIFIED');
  });

  it('hides PENDING and HOUSEHOLD organizations from non-members', async () => {
    await expect(
      service.getDetail(publicAuth, IDS.pendingNgo),
    ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);

    await expect(
      service.getDetail(publicAuth, IDS.household),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('selects locationId from search matchedLocation and excludes it from otherLocations', async () => {
    const result = await service.getDetail(
      publicAuth,
      IDS.activeNgo,
      IDS.activeNgoSecondary,
    );

    expect(result.selectedLocation?.id).toBe(IDS.activeNgoSecondary);
    expect(result.otherLocations.map((location) => location.id)).toEqual([
      IDS.activeNgoPrimary,
    ]);
    expect(
      result.otherLocations.some(
        (location) => location.id === IDS.activeNgoInactive,
      ),
    ).toBe(false);
  });

  it('returns 404 for inactive, foreign, and unknown locationIds', async () => {
    await expect(
      service.getDetail(publicAuth, IDS.activeNgo, IDS.activeNgoInactive),
    ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);

    await expect(
      service.getDetail(publicAuth, IDS.activeNgo, IDS.foreignLoc),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      service.getDetail(
        publicAuth,
        IDS.activeNgo,
        '0c999999-9999-4999-8999-999999999999',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('selects primary ACTIVE location when locationId is omitted', async () => {
    const result = await service.getDetail(publicAuth, IDS.activeNgo);

    expect(result.selectedLocation?.id).toBe(IDS.activeNgoPrimary);
    expect(result.otherLocations.map((location) => location.id)).toEqual([
      IDS.activeNgoSecondary,
    ]);
  });

  it('uses deterministic ACTIVE fallback when no primary location exists', async () => {
    const result = await service.getDetail(publicAuth, IDS.noPrimaryNgo);

    expect(result.selectedLocation?.id).toBe(IDS.noPrimaryLocA);
    expect(result.otherLocations.map((location) => location.id)).toEqual([
      IDS.noPrimaryLocB,
    ]);
  });

  it('returns selectedLocation null when the organization has no ACTIVE locations', async () => {
    const result = await service.getDetail(publicAuth, IDS.noLocationsNgo);

    expect(result.selectedLocation).toBeNull();
    expect(result.otherLocations).toEqual([]);
  });

  it('returns 404 for a missing organization', async () => {
    await expect(
      service.getDetail(
        publicAuth,
        '0c999999-9999-4999-8999-999999999998',
      ),
    ).rejects.toThrow(ORGANIZATION_NOT_FOUND_MESSAGE);
  });
});

function authContext(userId: string): AuthenticatedSessionContext {
  return {
    userId,
    sessionId: '00000000-0000-4000-8000-000000000099',
    user: {
      id: userId,
      fullName: 'Detail Integration User',
      email: 'detail@resqgrid.test',
      phone: '+919998000000',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };
}

async function cleanupDetailIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db
    .delete(organizationLocations)
    .where(inArray(organizationLocations.organizationId, [...ORG_IDS]));
  await db
    .delete(memberships)
    .where(inArray(memberships.organizationId, [...ORG_IDS]));
  await db.delete(organizations).where(inArray(organizations.id, [...ORG_IDS]));
  await db
    .delete(users)
    .where(
      or(
        eq(users.id, IDS.memberUser),
        eq(users.id, IDS.publicUser),
        eq(users.email, USER_EMAIL_MEMBER),
        eq(users.email, USER_EMAIL_PUBLIC),
        eq(users.phone, USER_PHONE_MEMBER),
        eq(users.phone, USER_PHONE_PUBLIC),
      ),
    );
}

async function seedDetailIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db.insert(users).values([
    {
      id: IDS.memberUser,
      fullName: 'Detail Member User',
      phone: USER_PHONE_MEMBER,
      email: USER_EMAIL_MEMBER,
      passwordHash: 'integration-test-password-hash',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date(),
    },
    {
      id: IDS.publicUser,
      fullName: 'Detail Public User',
      phone: USER_PHONE_PUBLIC,
      email: USER_EMAIL_PUBLIC,
      passwordHash: 'integration-test-password-hash',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date(),
    },
  ]);

  await db.insert(organizations).values([
    {
      id: IDS.activeNgo,
      name: 'Detail Active NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.memberUser,
      approvedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      id: IDS.pendingNgo,
      name: 'Detail Pending NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'PENDING_VERIFICATION',
      createdByUserId: IDS.memberUser,
    },
    {
      id: IDS.household,
      name: 'Detail Household',
      type: 'HOUSEHOLD',
      capability: 'DONATE',
      status: 'ACTIVE',
      createdByUserId: IDS.memberUser,
    },
    {
      id: IDS.noPrimaryNgo,
      name: 'Detail No Primary NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.memberUser,
      approvedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      id: IDS.noLocationsNgo,
      name: 'Detail No Locations NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.memberUser,
      approvedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      id: IDS.foreignOrg,
      name: 'Detail Foreign NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.memberUser,
      approvedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  ]);

  await db.insert(memberships).values([
    {
      userId: IDS.memberUser,
      organizationId: IDS.activeNgo,
      role: 'OWNER',
      status: 'ACTIVE',
    },
    {
      userId: IDS.memberUser,
      organizationId: IDS.pendingNgo,
      role: 'OWNER',
      status: 'ACTIVE',
    },
    {
      userId: IDS.memberUser,
      organizationId: IDS.household,
      role: 'OWNER',
      status: 'ACTIVE',
    },
  ]);

  const mumbai = geographyPointFromCoordinates(72.8777, 19.076);
  const delhi = geographyPointFromCoordinates(77.209, 28.6139);

  await db.insert(organizationLocations).values([
    {
      id: IDS.activeNgoPrimary,
      organizationId: IDS.activeNgo,
      name: 'Mumbai Primary',
      addressLine1: '1 Marine Drive',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400001',
      country: 'IN',
      location: mumbai,
      isPrimary: true,
      status: 'ACTIVE',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      id: IDS.activeNgoSecondary,
      organizationId: IDS.activeNgo,
      name: 'Delhi Secondary',
      addressLine1: '1 CP',
      city: 'Delhi',
      state: 'Delhi',
      postalCode: '110001',
      country: 'IN',
      location: delhi,
      isPrimary: false,
      status: 'ACTIVE',
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
    },
    {
      id: IDS.activeNgoInactive,
      organizationId: IDS.activeNgo,
      name: 'Inactive Branch',
      addressLine1: '9 Nowhere',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400001',
      country: 'IN',
      location: mumbai,
      isPrimary: false,
      status: 'INACTIVE',
      createdAt: new Date('2026-01-03T00:00:00.000Z'),
    },
    {
      id: IDS.pendingNgoLoc,
      organizationId: IDS.pendingNgo,
      name: 'Pending HQ',
      addressLine1: '2 Pending St',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400002',
      country: 'IN',
      location: mumbai,
      isPrimary: true,
      status: 'ACTIVE',
    },
    {
      id: IDS.householdLoc,
      organizationId: IDS.household,
      name: 'Home',
      addressLine1: '3 Home St',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400003',
      country: 'IN',
      location: mumbai,
      isPrimary: true,
      status: 'ACTIVE',
    },
    {
      id: IDS.noPrimaryLocA,
      organizationId: IDS.noPrimaryNgo,
      name: 'Earlier Branch',
      addressLine1: '4 Early St',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400004',
      country: 'IN',
      location: mumbai,
      isPrimary: false,
      status: 'ACTIVE',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      id: IDS.noPrimaryLocB,
      organizationId: IDS.noPrimaryNgo,
      name: 'Later Branch',
      addressLine1: '5 Later St',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400005',
      country: 'IN',
      location: mumbai,
      isPrimary: false,
      status: 'ACTIVE',
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
    },
    {
      id: IDS.foreignLoc,
      organizationId: IDS.foreignOrg,
      name: 'Foreign Branch',
      addressLine1: '6 Foreign St',
      city: 'Pune',
      state: 'Maharashtra',
      postalCode: '411001',
      country: 'IN',
      location: geographyPointFromCoordinates(73.8567, 18.5204),
      isPrimary: true,
      status: 'ACTIVE',
    },
  ]);
}
