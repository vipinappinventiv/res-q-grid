import {
  ConflictException,
  ForbiddenException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import {
  ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
  ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
  ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../constants/messages.constants';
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
import type { CreateOrganizationLocationDto } from './dto/create-organization-location.dto';
import { OrganizationsService } from './organizations.service';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';

const IDS = {
  owner: '12111111-1111-4111-8111-111111111111',
  admin: '12111111-1111-4111-8111-111111111112',
  manager: '12111111-1111-4111-8111-111111111113',
  operator: '12111111-1111-4111-8111-111111111114',
  member: '12111111-1111-4111-8111-111111111115',
  outsider: '12111111-1111-4111-8111-111111111116',
  activeNgo: '12222222-2222-4222-8222-222222222222',
  pendingNgo: '12333333-3333-4333-8333-333333333333',
  suspendedNgo: '12444444-4444-4444-8444-444444444444',
  rejectedNgo: '12555555-5555-4555-8555-555555555555',
  otherNgo: '12666666-6666-4666-8666-666666666666',
  primaryLoc: '12777777-7777-4777-8777-777777777701',
  olderSecondaryLoc: '12777777-7777-4777-8777-777777777702',
  newerSecondaryLoc: '12777777-7777-4777-8777-777777777703',
  inactiveLoc: '12777777-7777-4777-8777-777777777704',
  otherOrgLoc: '12777777-7777-4777-8777-777777777705',
} as const;

const USER_IDS = [
  IDS.owner,
  IDS.admin,
  IDS.manager,
  IDS.operator,
  IDS.member,
  IDS.outsider,
] as const;

const ORG_IDS = [
  IDS.activeNgo,
  IDS.pendingNgo,
  IDS.suspendedNgo,
  IDS.rejectedNgo,
  IDS.otherNgo,
] as const;

const locationDto: CreateOrganizationLocationDto = {
  name: 'Branch',
  addressLine1: '1 Test Road',
  addressLine2: null,
  city: 'Mumbai',
  state: 'Maharashtra',
  postalCode: '400001',
  country: 'IN',
  latitude: 19.076,
  longitude: 72.8777,
};

describe('OrganizationsService location management PostgreSQL integration', () => {
  let client: Sql;
  let db: PostgresJsDatabase<typeof schema>;
  let service: OrganizationsService;
  const ownerAuth = authContext(IDS.owner);
  const memberAuth = authContext(IDS.member);
  const outsiderAuth = authContext(IDS.outsider);
  const superAdminAuth = authContext(IDS.outsider, 'SUPER_ADMIN');

  beforeAll(async () => {
    client = postgres(DATABASE_URL, { max: 10 });
    db = drizzle(client, { schema });

    await client`SELECT 1`;
    await client`CREATE EXTENSION IF NOT EXISTS postgis`;

    service = new OrganizationsService({ db } as unknown as DatabaseService);

    await cleanupLocationIntegrationData(db);
    await seedLocationIntegrationData(db);
  }, 60_000);

  afterAll(async () => {
    if (db) {
      await cleanupLocationIntegrationData(db);
    }
    if (client) {
      await client.end({ timeout: 5 });
    }
  }, 60_000);

  beforeEach(async () => {
    await db
      .delete(organizationLocations)
      .where(inArray(organizationLocations.organizationId, [...ORG_IDS]));
    await db
      .update(organizations)
      .set({ status: 'ACTIVE', updatedAt: new Date() })
      .where(eq(organizations.id, IDS.activeNgo));
    await db
      .update(organizations)
      .set({ status: 'PENDING_VERIFICATION', updatedAt: new Date() })
      .where(eq(organizations.id, IDS.pendingNgo));
    await db
      .update(organizations)
      .set({ status: 'SUSPENDED', updatedAt: new Date() })
      .where(eq(organizations.id, IDS.suspendedNgo));
    await db
      .update(organizations)
      .set({ status: 'REJECTED', updatedAt: new Date() })
      .where(eq(organizations.id, IDS.rejectedNgo));
    await db
      .update(organizations)
      .set({ status: 'ACTIVE', updatedAt: new Date() })
      .where(eq(organizations.id, IDS.otherNgo));
  });

  it('creates a location for ACTIVE and PENDING_VERIFICATION organizations', async () => {
    const active = await service.createLocation(
      ownerAuth,
      IDS.activeNgo,
      locationDto,
    );
    expect(active.location.organizationId).toBe(IDS.activeNgo);
    expect(active.location.status).toBe('ACTIVE');
    expect(active.location.latitude).toBeCloseTo(19.076, 5);
    expect(active.location.longitude).toBeCloseTo(72.8777, 5);
    expect(active.location.updatedAt).toBeInstanceOf(Date);

    const pending = await service.createLocation(
      ownerAuth,
      IDS.pendingNgo,
      locationDto,
    );
    expect(pending.location.organizationId).toBe(IDS.pendingNgo);

    const rows = await db
      .select({ organizationId: organizationLocations.organizationId })
      .from(organizationLocations)
      .where(inArray(organizationLocations.organizationId, [...ORG_IDS]));
    expect(rows).toHaveLength(2);
  });

  it.each([
    [IDS.suspendedNgo, 'SUSPENDED'],
    [IDS.rejectedNgo, 'REJECTED'],
  ] as const)(
    'returns 409 for %s organizations without inserting a location',
    async (organizationId) => {
      const before = await db
        .select({ id: organizationLocations.id })
        .from(organizationLocations)
        .where(eq(organizationLocations.organizationId, organizationId));

      let thrown: unknown;
      try {
        await service.createLocation(ownerAuth, organizationId, locationDto);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(ConflictException);
      expect(thrown).toMatchObject({
        message: ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE,
      });

      const after = await db
        .select({ id: organizationLocations.id })
        .from(organizationLocations)
        .where(eq(organizationLocations.organizationId, organizationId));
      expect(after).toEqual(before);
      expect(after).toHaveLength(0);
    },
  );

  it('serializes concurrent location create against organization suspension', async () => {
    let releaseSuspendHold!: () => void;
    const suspendHold = new Promise<void>((resolve) => {
      releaseSuspendHold = resolve;
    });
    let markSuspendLocked!: () => void;
    const suspendLocked = new Promise<void>((resolve) => {
      markSuspendLocked = resolve;
    });

    const suspendPromise = db.transaction(async (tx) => {
      await tx
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, IDS.activeNgo))
        .limit(1)
        .for('update');
      markSuspendLocked();
      await suspendHold;
      await tx
        .update(organizations)
        .set({ status: 'SUSPENDED', updatedAt: new Date() })
        .where(eq(organizations.id, IDS.activeNgo));
    });

    try {
      await suspendLocked;

      const createPromise = service.createLocation(
        ownerAuth,
        IDS.activeNgo,
        locationDto,
      );

      await waitForBlockedQuery(client);
      releaseSuspendHold();

      await expect(createPromise).rejects.toThrow(
        ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE,
      );
      await suspendPromise;

      const rows = await db
        .select({ id: organizationLocations.id })
        .from(organizationLocations)
        .where(eq(organizationLocations.organizationId, IDS.activeNgo));
      expect(rows).toHaveLength(0);
    } finally {
      await suspendPromise.catch(() => undefined);
      await db
        .update(organizations)
        .set({ status: 'ACTIVE', updatedAt: new Date() })
        .where(eq(organizations.id, IDS.activeNgo));
    }
  });

  it('keeps a created location when the organization is suspended after creation', async () => {
    const created = await service.createLocation(
      ownerAuth,
      IDS.activeNgo,
      locationDto,
    );
    expect(created.location.status).toBe('ACTIVE');

    await db
      .update(organizations)
      .set({ status: 'SUSPENDED', updatedAt: new Date() })
      .where(eq(organizations.id, IDS.activeNgo));

    const [org] = await db
      .select({ status: organizations.status })
      .from(organizations)
      .where(eq(organizations.id, IDS.activeNgo));
    expect(org?.status).toBe('SUSPENDED');

    const rows = await db
      .select({ id: organizationLocations.id })
      .from(organizationLocations)
      .where(eq(organizationLocations.organizationId, IDS.activeNgo));
    expect(rows).toHaveLength(1);
  });

  it('lists and fetches ACTIVE locations with derived coordinates', async () => {
    await seedManagedLocations(db);

    const listed = await service.listLocations(memberAuth, IDS.activeNgo);
    expect(listed.items.map((item) => item.id)).toEqual([
      IDS.primaryLoc,
      IDS.olderSecondaryLoc,
      IDS.newerSecondaryLoc,
    ]);
    expect(listed.items.some((item) => item.id === IDS.inactiveLoc)).toBe(
      false,
    );
    expect(listed.items[0]?.latitude).toBeCloseTo(19.076, 5);
    expect(listed.items[0]?.longitude).toBeCloseTo(72.8777, 5);
    expect(JSON.stringify(listed)).not.toContain('geography');

    const detail = await service.getLocation(
      ownerAuth,
      IDS.activeNgo,
      IDS.olderSecondaryLoc,
    );
    expect(detail.location.id).toBe(IDS.olderSecondaryLoc);
    expect(detail.location.latitude).toBeCloseTo(18.52, 5);
    expect(detail.location.longitude).toBeCloseTo(73.85, 5);
  });

  it('hides foreign, inactive, and unauthorized location reads', async () => {
    await seedManagedLocations(db);

    await expect(
      service.getLocation(ownerAuth, IDS.activeNgo, IDS.inactiveLoc),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.getLocation(ownerAuth, IDS.activeNgo, IDS.otherOrgLoc),
    ).rejects.toMatchObject({ message: ORGANIZATION_NOT_FOUND_MESSAGE });
    await expect(
      service.listLocations(outsiderAuth, IDS.activeNgo),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.listLocations(superAdminAuth, IDS.activeNgo),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('allows location mutations while the organization is PENDING_VERIFICATION', async () => {
    const created = await service.createLocation(
      ownerAuth,
      IDS.pendingNgo,
      locationDto,
    );

    const updated = await service.updateLocation(
      ownerAuth,
      IDS.pendingNgo,
      created.location.id,
      { name: 'Pending updated' },
    );
    expect(updated.location.name).toBe('Pending updated');

    const extra = await service.createLocation(ownerAuth, IDS.pendingNgo, {
      ...locationDto,
      name: 'Pending extra',
    });
    const deleted = await service.deleteLocation(
      ownerAuth,
      IDS.pendingNgo,
      extra.location.id,
    );
    expect(deleted.location.status).toBe('INACTIVE');
  });

  it.each([
    ['OWNER', IDS.owner],
    ['ADMIN', IDS.admin],
    ['MANAGER', IDS.manager],
    ['OPERATOR', IDS.operator],
  ] as const)(
    'allows %s to edit and delete locations',
    async (_role, userId) => {
      await seedManagedLocations(db);
      const auth = authContext(userId);

      const updated = await service.updateLocation(
        auth,
        IDS.activeNgo,
        IDS.newerSecondaryLoc,
        { name: `${userId}-updated` },
      );
      expect(updated.location.name).toBe(`${userId}-updated`);

      const deleted = await service.deleteLocation(
        auth,
        IDS.activeNgo,
        IDS.newerSecondaryLoc,
      );
      expect(deleted.location.status).toBe('INACTIVE');
    },
  );

  it('forbids MEMBER mutations', async () => {
    await seedManagedLocations(db);

    await expect(
      service.updateLocation(memberAuth, IDS.activeNgo, IDS.primaryLoc, {
        name: 'Nope',
      }),
    ).rejects.toMatchObject({
      message: ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
    });
    await expect(
      service.deleteLocation(memberAuth, IDS.activeNgo, IDS.newerSecondaryLoc),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('updates a single coordinate using the stored counterpart', async () => {
    await seedManagedLocations(db);

    const updated = await service.updateLocation(
      ownerAuth,
      IDS.activeNgo,
      IDS.primaryLoc,
      { latitude: 19.1 },
    );
    expect(updated.location.latitude).toBeCloseTo(19.1, 5);
    expect(updated.location.longitude).toBeCloseTo(72.8777, 5);
    expect(updated.location.updatedAt.getTime()).toBeGreaterThan(
      updated.location.createdAt.getTime(),
    );
  });

  it('soft-deletes a non-primary location and keeps the current primary', async () => {
    await seedManagedLocations(db);

    const deleted = await service.deleteLocation(
      ownerAuth,
      IDS.activeNgo,
      IDS.newerSecondaryLoc,
    );
    expect(deleted.location.status).toBe('INACTIVE');

    const [row] = await db
      .select({
        status: organizationLocations.status,
        isPrimary: organizationLocations.isPrimary,
      })
      .from(organizationLocations)
      .where(eq(organizationLocations.id, IDS.newerSecondaryLoc));
    expect(row).toEqual({ status: 'INACTIVE', isPrimary: false });

    const listed = await service.listLocations(ownerAuth, IDS.activeNgo);
    expect(listed.items.map((item) => item.id)).toEqual([
      IDS.primaryLoc,
      IDS.olderSecondaryLoc,
    ]);
    expect(listed.items[0]?.isPrimary).toBe(true);
  });

  it('promotes the oldest remaining ACTIVE location when deleting the primary', async () => {
    await seedManagedLocations(db);

    await service.deleteLocation(ownerAuth, IDS.activeNgo, IDS.primaryLoc);

    const rows = await db
      .select({
        id: organizationLocations.id,
        status: organizationLocations.status,
        isPrimary: organizationLocations.isPrimary,
      })
      .from(organizationLocations)
      .where(eq(organizationLocations.organizationId, IDS.activeNgo));

    const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
    expect(byId[IDS.primaryLoc]).toMatchObject({
      status: 'INACTIVE',
      isPrimary: false,
    });
    expect(byId[IDS.olderSecondaryLoc]).toMatchObject({
      status: 'ACTIVE',
      isPrimary: true,
    });
    expect(byId[IDS.newerSecondaryLoc]).toMatchObject({
      status: 'ACTIVE',
      isPrimary: false,
    });

    const activePrimaries = rows.filter(
      (row) => row.status === 'ACTIVE' && row.isPrimary,
    );
    expect(activePrimaries).toHaveLength(1);
  });

  it('rejects deleting the last remaining ACTIVE location', async () => {
    await service.createLocation(ownerAuth, IDS.activeNgo, locationDto);
    const listed = await service.listLocations(ownerAuth, IDS.activeNgo);
    const onlyLocationId = listed.items[0]?.id;
    if (onlyLocationId === undefined) {
      throw new Error('Expected the last ACTIVE location to exist.');
    }

    await expect(
      service.deleteLocation(ownerAuth, IDS.activeNgo, onlyLocationId),
    ).rejects.toMatchObject({
      message: ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
    });

    const [row] = await db
      .select({ status: organizationLocations.status })
      .from(organizationLocations)
      .where(eq(organizationLocations.id, onlyLocationId));
    expect(row?.status).toBe('ACTIVE');
  });

  it('serializes concurrent location update against organization suspension', async () => {
    await seedManagedLocations(db);

    let releaseSuspendHold!: () => void;
    const suspendHold = new Promise<void>((resolve) => {
      releaseSuspendHold = resolve;
    });
    let markSuspendLocked!: () => void;
    const suspendLocked = new Promise<void>((resolve) => {
      markSuspendLocked = resolve;
    });

    const suspendPromise = db.transaction(async (tx) => {
      await tx
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, IDS.activeNgo))
        .limit(1)
        .for('update');
      markSuspendLocked();
      await suspendHold;
      await tx
        .update(organizations)
        .set({ status: 'SUSPENDED', updatedAt: new Date() })
        .where(eq(organizations.id, IDS.activeNgo));
    });

    try {
      await suspendLocked;

      const updatePromise = service.updateLocation(
        ownerAuth,
        IDS.activeNgo,
        IDS.primaryLoc,
        { name: 'Should not apply' },
      );

      await waitForBlockedQuery(client);
      releaseSuspendHold();

      await expect(updatePromise).rejects.toThrow(
        ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE,
      );
      await suspendPromise;

      const [row] = await db
        .select({ name: organizationLocations.name })
        .from(organizationLocations)
        .where(eq(organizationLocations.id, IDS.primaryLoc));
      expect(row?.name).toBe('Primary');
    } finally {
      await suspendPromise.catch(() => undefined);
      await db
        .update(organizations)
        .set({ status: 'ACTIVE', updatedAt: new Date() })
        .where(eq(organizations.id, IDS.activeNgo));
    }
  });

  it.each([IDS.suspendedNgo, IDS.rejectedNgo] as const)(
    'blocks location mutations for organization %s',
    async (organizationId) => {
      await db.insert(organizationLocations).values({
        organizationId,
        name: 'Blocked',
        addressLine1: '1 Test Road',
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400001',
        country: 'IN',
        location: geographyPointFromCoordinates(72.8777, 19.076),
        isPrimary: true,
        status: 'ACTIVE',
      });
      const [location] = await db
        .select({ id: organizationLocations.id })
        .from(organizationLocations)
        .where(eq(organizationLocations.organizationId, organizationId));

      await expect(
        service.updateLocation(ownerAuth, organizationId, location.id, {
          name: 'Nope',
        }),
      ).rejects.toMatchObject({
        message: ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE,
      });
    },
  );

  it('serializes concurrent primary deletion and keeps one ACTIVE primary', async () => {
    await seedManagedLocations(db);

    const results = await Promise.allSettled([
      service.deleteLocation(ownerAuth, IDS.activeNgo, IDS.primaryLoc),
      service.deleteLocation(ownerAuth, IDS.activeNgo, IDS.olderSecondaryLoc),
    ]);

    expect(results.some((result) => result.status === 'fulfilled')).toBe(true);

    const rows = await db
      .select({
        id: organizationLocations.id,
        status: organizationLocations.status,
        isPrimary: organizationLocations.isPrimary,
      })
      .from(organizationLocations)
      .where(
        and(
          eq(organizationLocations.organizationId, IDS.activeNgo),
          eq(organizationLocations.status, 'ACTIVE'),
        ),
      );

    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows.filter((row) => row.isPrimary)).toHaveLength(1);
  });

  it('allows only one concurrent delete when two ACTIVE locations remain', async () => {
    await db.insert(organizationLocations).values([
      {
        id: IDS.primaryLoc,
        organizationId: IDS.activeNgo,
        name: 'Primary',
        addressLine1: '1 Marine Drive',
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400001',
        country: 'IN',
        location: geographyPointFromCoordinates(72.8777, 19.076),
        isPrimary: true,
        status: 'ACTIVE',
      },
      {
        id: IDS.olderSecondaryLoc,
        organizationId: IDS.activeNgo,
        name: 'Secondary',
        addressLine1: '2 FC Road',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411001',
        country: 'IN',
        location: geographyPointFromCoordinates(73.85, 18.52),
        isPrimary: false,
        status: 'ACTIVE',
      },
    ]);

    const results = await Promise.allSettled([
      service.deleteLocation(ownerAuth, IDS.activeNgo, IDS.primaryLoc),
      service.deleteLocation(ownerAuth, IDS.activeNgo, IDS.olderSecondaryLoc),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(ConflictException);
    expect(rejected[0]?.reason).toMatchObject({
      message: ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
      status: HttpStatus.CONFLICT,
    });

    const remaining = await db
      .select({
        id: organizationLocations.id,
        isPrimary: organizationLocations.isPrimary,
      })
      .from(organizationLocations)
      .where(
        and(
          eq(organizationLocations.organizationId, IDS.activeNgo),
          eq(organizationLocations.status, 'ACTIVE'),
        ),
      );
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.isPrimary).toBe(true);
  });
});

function authContext(
  userId: string,
  platformRole: 'USER' | 'SUPER_ADMIN' = 'USER',
): AuthenticatedSessionContext {
  return {
    userId,
    sessionId: `session-${userId}`,
    user: {
      id: userId,
      fullName: 'Location User',
      email: `${userId}@resqgrid.test`,
      phone: '+919998000300',
      platformRole,
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };
}

async function seedManagedLocations(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db.insert(organizationLocations).values([
    {
      id: IDS.primaryLoc,
      organizationId: IDS.activeNgo,
      name: 'Primary',
      addressLine1: '1 Marine Drive',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400001',
      country: 'IN',
      location: geographyPointFromCoordinates(72.8777, 19.076),
      isPrimary: true,
      status: 'ACTIVE',
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
      updatedAt: new Date('2026-12-10T10:00:00.000Z'),
    },
    {
      id: IDS.olderSecondaryLoc,
      organizationId: IDS.activeNgo,
      name: 'Older secondary',
      addressLine1: '2 FC Road',
      city: 'Pune',
      state: 'Maharashtra',
      postalCode: '411001',
      country: 'IN',
      location: geographyPointFromCoordinates(73.85, 18.52),
      isPrimary: false,
      status: 'ACTIVE',
      createdAt: new Date('2026-12-11T10:00:00.000Z'),
      updatedAt: new Date('2026-12-11T10:00:00.000Z'),
    },
    {
      id: IDS.newerSecondaryLoc,
      organizationId: IDS.activeNgo,
      name: 'Newer secondary',
      addressLine1: '3 Brigade Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
      country: 'IN',
      location: geographyPointFromCoordinates(77.5946, 12.9716),
      isPrimary: false,
      status: 'ACTIVE',
      createdAt: new Date('2026-12-12T10:00:00.000Z'),
      updatedAt: new Date('2026-12-12T10:00:00.000Z'),
    },
    {
      id: IDS.inactiveLoc,
      organizationId: IDS.activeNgo,
      name: 'Inactive',
      addressLine1: '4 Closed Road',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400002',
      country: 'IN',
      location: geographyPointFromCoordinates(72.88, 19.08),
      isPrimary: false,
      status: 'INACTIVE',
      createdAt: new Date('2026-12-09T10:00:00.000Z'),
      updatedAt: new Date('2026-12-09T10:00:00.000Z'),
    },
    {
      id: IDS.otherOrgLoc,
      organizationId: IDS.otherNgo,
      name: 'Foreign',
      addressLine1: '5 Other Road',
      city: 'Delhi',
      state: 'Delhi',
      postalCode: '110001',
      country: 'IN',
      location: geographyPointFromCoordinates(77.209, 28.6139),
      isPrimary: true,
      status: 'ACTIVE',
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
      updatedAt: new Date('2026-12-10T10:00:00.000Z'),
    },
  ]);
}

async function seedLocationIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db.insert(users).values(
    USER_IDS.map((id, index) => ({
      id,
      fullName: `Location User ${index + 1}`,
      email: `org-location-${index + 1}@resqgrid.test`,
      phone: `+9199980120${index + 1}`,
      passwordHash: 'hash',
      platformRole: 'USER',
      status: 'ACTIVE' as const,
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    })),
  );

  await db.insert(organizations).values([
    {
      id: IDS.activeNgo,
      name: 'Active Location NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.owner,
      approvedAt: new Date('2026-01-02T00:00:00.000Z'),
      approvedByUserId: IDS.owner,
    },
    {
      id: IDS.pendingNgo,
      name: 'Pending Location NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'PENDING_VERIFICATION',
      createdByUserId: IDS.owner,
    },
    {
      id: IDS.suspendedNgo,
      name: 'Suspended Location NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'SUSPENDED',
      createdByUserId: IDS.owner,
      approvedAt: new Date('2026-01-02T00:00:00.000Z'),
      approvedByUserId: IDS.owner,
    },
    {
      id: IDS.rejectedNgo,
      name: 'Rejected Location NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'REJECTED',
      createdByUserId: IDS.owner,
    },
    {
      id: IDS.otherNgo,
      name: 'Other Location NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.owner,
      approvedAt: new Date('2026-01-02T00:00:00.000Z'),
      approvedByUserId: IDS.owner,
    },
  ]);

  const membershipRows: Array<{
    userId: string;
    organizationId: string;
    role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'OPERATOR' | 'MEMBER';
    status: 'ACTIVE';
  }> = [];

  for (const organizationId of [
    IDS.activeNgo,
    IDS.pendingNgo,
    IDS.suspendedNgo,
    IDS.rejectedNgo,
  ]) {
    membershipRows.push(
      {
        userId: IDS.owner,
        organizationId,
        role: 'OWNER',
        status: 'ACTIVE',
      },
      {
        userId: IDS.admin,
        organizationId,
        role: 'ADMIN',
        status: 'ACTIVE',
      },
      {
        userId: IDS.manager,
        organizationId,
        role: 'MANAGER',
        status: 'ACTIVE',
      },
      {
        userId: IDS.operator,
        organizationId,
        role: 'OPERATOR',
        status: 'ACTIVE',
      },
      {
        userId: IDS.member,
        organizationId,
        role: 'MEMBER',
        status: 'ACTIVE',
      },
    );
  }

  membershipRows.push({
    userId: IDS.owner,
    organizationId: IDS.otherNgo,
    role: 'OWNER',
    status: 'ACTIVE',
  });

  await db.insert(memberships).values(membershipRows);
}

async function waitForBlockedQuery(client: Sql): Promise<void> {
  const deadline = Date.now() + 5_000;

  while (Date.now() < deadline) {
    const [row] = await client<{ waiting: boolean }[]>`
      SELECT EXISTS (
        SELECT 1
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND pid <> pg_backend_pid()
          AND wait_event_type = 'Lock'
      ) AS waiting
    `;

    if (row?.waiting === true) {
      return;
    }

    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }

  throw new Error('Timed out waiting for a blocked PostgreSQL lock.');
}

async function cleanupLocationIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db
    .delete(organizationLocations)
    .where(inArray(organizationLocations.organizationId, [...ORG_IDS]));
  await db
    .delete(memberships)
    .where(inArray(memberships.organizationId, [...ORG_IDS]));
  await db.delete(organizations).where(inArray(organizations.id, [...ORG_IDS]));
  await db.delete(users).where(inArray(users.id, [...USER_IDS]));
}
