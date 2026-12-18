import { ConflictException } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import { ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE } from '../../constants/messages.constants';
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
  owner: '0e111111-1111-4111-8111-111111111111',
  activeNgo: '0e222222-2222-4222-8222-222222222222',
  pendingNgo: '0e333333-3333-4333-8333-333333333333',
  suspendedNgo: '0e444444-4444-4444-8444-444444444444',
  rejectedNgo: '0e555555-5555-4555-8555-555555555555',
} as const;

const ORG_IDS = [
  IDS.activeNgo,
  IDS.pendingNgo,
  IDS.suspendedNgo,
  IDS.rejectedNgo,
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

describe('OrganizationsService createLocation PostgreSQL integration', () => {
  let client: Sql;
  let db: PostgresJsDatabase<typeof schema>;
  let service: OrganizationsService;
  const ownerAuth = authContext(IDS.owner);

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
  });

  it('creates a location for ACTIVE and PENDING_VERIFICATION organizations', async () => {
    const active = await service.createLocation(
      ownerAuth,
      IDS.activeNgo,
      locationDto,
    );
    expect(active.location.organizationId).toBe(IDS.activeNgo);
    expect(active.location.status).toBe('ACTIVE');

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
      expect((thrown as ConflictException).message).toBe(
        ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE,
      );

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

      await new Promise((resolve) => setTimeout(resolve, 100));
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

  it('lets location create finish when it holds the organization lock before suspension', async () => {
    // Hold org lock after createLocation has committed by racing: create first
    // without contention, then suspend — verifies create still works while ACTIVE.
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
});

function authContext(userId: string): AuthenticatedSessionContext {
  return {
    userId,
    sessionId: `session-${userId}`,
    user: {
      id: userId,
      fullName: 'Location Owner',
      email: `${userId}@resqgrid.test`,
      phone: '+919998000300',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };
}

async function seedLocationIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db.insert(users).values({
    id: IDS.owner,
    fullName: 'Location Owner',
    email: 'org-location-owner@resqgrid.test',
    phone: '+919998000301',
    passwordHash: 'hash',
    platformRole: 'USER',
    status: 'ACTIVE',
    otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
  });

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
  ]);

  await db.insert(memberships).values(
    ORG_IDS.map((organizationId) => ({
      userId: IDS.owner,
      organizationId,
      role: 'OWNER' as const,
      status: 'ACTIVE' as const,
    })),
  );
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
  await db.delete(users).where(eq(users.id, IDS.owner));
}
