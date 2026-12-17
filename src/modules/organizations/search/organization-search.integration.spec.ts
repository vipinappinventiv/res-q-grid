import { ConfigService } from '@nestjs/config';
import { eq, inArray, or } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import type { AppConfig } from '../../../config/env.validation';
import { geographyPointFromCoordinates } from '../../../database/geography-point';
import * as schema from '../../../database/schema';
import {
  memberships,
  organizationLocations,
  organizations,
  users,
} from '../../../database/schema';
import type { DatabaseService } from '../../../database/database.service';
import {
  decodeOrganizationSearchCursor,
  hashOrganizationSearchIntent,
} from './organization-search-cursor';
import { OrganizationSearchService } from './organization-search.service';
import { parseOrganizationSearchQuery } from './parse-organization-search-query';

/**
 * Live PostgreSQL + PostGIS integration tests for organization search.
 * Requires DATABASE_URL (defaults to local Docker Compose credentials).
 */
const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

/** Fixed Mumbai-area viewer coordinates for nearby tests. */
const TEST_LAT = 19.076;
const TEST_LNG = 72.8777;

const IDS = {
  user: '0a111111-1111-4111-8111-111111111111',
  abc: '0a222222-2222-4222-8222-222222222222',
  abcMumbai: '0a222222-2222-4222-8222-222222222201',
  abcDelhi: '0a222222-2222-4222-8222-222222222202',
  mumbaiOnly: '0a333333-3333-4333-8333-333333333333',
  mumbaiOnlyLoc: '0a333333-3333-4333-8333-333333333301',
  ghost: '0a444444-4444-4444-8444-444444444444',
  ghostLoc: '0a444444-4444-4444-8444-444444444401',
  nameOnly: '0a555555-5555-4555-8555-555555555555',
  nearCafe: '0a666666-6666-4666-8666-666666666666',
  nearCafeLoc: '0a666666-6666-4666-8666-666666666601',
  farFoundation: '0a777777-7777-4777-8777-777777777777',
  farFoundationLoc: '0a777777-7777-4777-8777-777777777701',
  distantHotel: '0a888888-8888-4888-8888-888888888888',
  distantHotelLoc: '0a888888-8888-4888-8888-888888888801',
  twinA: '0a999999-0000-4000-8000-000000000001',
  twinB: '0a999999-0000-4000-8000-000000000002',
  shelter: '0ab11111-1111-4111-8111-111111111111',
  shelterLoc: '0ab11111-1111-4111-8111-111111111101',
  foodBusiness: '0ab22222-2222-4222-8222-222222222222',
  foodBusinessLoc: '0ab22222-2222-4222-8222-222222222201',
  restaurant: '0ab33333-3333-4333-8333-333333333333',
  restaurantLoc: '0ab33333-3333-4333-8333-333333333301',
} as const;

const ORG_IDS = [
  IDS.abc,
  IDS.mumbaiOnly,
  IDS.ghost,
  IDS.nameOnly,
  IDS.nearCafe,
  IDS.farFoundation,
  IDS.distantHotel,
  IDS.twinA,
  IDS.twinB,
  IDS.shelter,
  IDS.foodBusiness,
  IDS.restaurant,
] as const;

describe('OrganizationSearchService PostgreSQL/PostGIS integration', () => {
  let client: Sql;
  let db: PostgresJsDatabase<typeof schema>;
  let service: OrganizationSearchService;

  beforeAll(async () => {
    client = postgres(DATABASE_URL, { max: 5 });
    db = drizzle(client, { schema });

    await client`SELECT 1`;
    await client`SELECT set_config('client_min_messages', 'warning', false)`;
    await client`CREATE EXTENSION IF NOT EXISTS postgis`;
    await client`CREATE EXTENSION IF NOT EXISTS pg_trgm`;

    const database = { db } as unknown as DatabaseService;
    const config = {
      get: (key: keyof AppConfig) => {
        if (key === 'SEARCH_CURSOR_HMAC_SECRET') {
          return CURSOR_SECRET;
        }
        throw new Error(`Unexpected config key ${String(key)}`);
      },
    } as unknown as ConfigService<AppConfig, true>;

    service = new OrganizationSearchService(database, config);

    await cleanupSearchIntegrationData(db);
    await seedSearchIntegrationData(db);
  }, 60_000);

  afterAll(async () => {
    if (db) {
      await cleanupSearchIntegrationData(db);
    }
    if (client) {
      await client.end({ timeout: 5 });
    }
  }, 60_000);

  it('enables pg_trgm and executes similarity()', async () => {
    const rows = await client`
      SELECT similarity('helping hands foundation', 'helping hands foundation') AS score
    `;
    expect(Number(rows[0]?.score)).toBe(1);
  });

  it('NGO returns NGO organizations, not non-NGO RECEIVE organizations', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      q: 'NGO',
      limit: 50,
    });
    const ids = result.items.map((item) => item.organizationId);

    expect(ids).toContain(IDS.abc);
    expect(ids).not.toContain(IDS.shelter);
    expect(result.items.every((item) => item.organizationType === 'NGO')).toBe(
      true,
    );
  });

  it('Restaurant returns restaurants, not other DONATE organizations', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      q: 'Restaurant',
      limit: 50,
    });
    const ids = result.items.map((item) => item.organizationId);

    expect(ids).toContain(IDS.restaurant);
    expect(ids).not.toContain(IDS.foodBusiness);
    expect(ids).not.toContain(IDS.nearCafe);
    expect(
      result.items.every((item) => item.organizationType === 'RESTAURANT'),
    ).toBe(true);
  });

  it('explicit RECEIVE capability finds eligible receiver organizations', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      q: 'receive',
      limit: 50,
    });
    const ids = result.items.map((item) => item.organizationId);

    expect(ids).toContain(IDS.shelter);
    expect(ids).toContain(IDS.abc);
    expect(result.items.every((item) => item.capability === 'RECEIVE')).toBe(
      true,
    );
  });

  it('independently explicit type and capability requires both', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      q: 'NGO receive',
      limit: 50,
    });
    const ids = result.items.map((item) => item.organizationId);

    expect(ids).toContain(IDS.abc);
    expect(ids).not.toContain(IDS.shelter);
    expect(
      result.items.every(
        (item) =>
          item.organizationType === 'NGO' && item.capability === 'RECEIVE',
      ),
    ).toBe(true);
  });

  it('NGO Delhi returns only orgs with an ACTIVE Delhi location', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      q: 'NGO Delhi',
    });
    const ids = result.items.map((item) => item.organizationId);

    expect(ids).toContain(IDS.abc);
    expect(ids).not.toContain(IDS.mumbaiOnly);
    expect(ids).not.toContain(IDS.ghost);
    expect(ids).not.toContain(IDS.farFoundation);
    expect(ids).not.toContain(IDS.shelter);
  });

  it('ABC NGO selects Delhi for explicit Delhi intent', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      q: 'NGO Delhi',
    });
    const abc = result.items.find((item) => item.organizationId === IDS.abc);

    expect(abc?.matchedLocation?.locationId).toBe(IDS.abcDelhi);
    expect(abc?.matchedLocation?.city).toBe('Delhi');
  });

  it('ABC NGO selects the nearest location when there is no explicit city', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      q: 'ABC Search Integration NGO',
      latitude: TEST_LAT,
      longitude: TEST_LNG,
    });
    const abc = result.items.find((item) => item.organizationId === IDS.abc);

    expect(abc?.matchedLocation?.locationId).toBe(IDS.abcMumbai);
    expect(abc?.matchedLocation?.city).toBe('Mumbai');
    expect(abc?.distanceMeters).toEqual(expect.any(Number));
    expect(abc!.distanceMeters!).toBeLessThan(5_000);
  });

  it('Hotel near me returns only eligible nearby hotels', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      q: 'Hotel near me',
      latitude: TEST_LAT,
      longitude: TEST_LNG,
    });
    const ids = result.items.map((item) => item.organizationId);

    expect(ids).toContain(IDS.nearCafe);
    expect(ids).not.toContain(IDS.distantHotel);
  });

  it('name + coordinates without nearby intent preserves far exact name matches', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      q: 'Far Search Integration Foundation',
      latitude: TEST_LAT,
      longitude: TEST_LNG,
    });
    const ids = result.items.map((item) => item.organizationId);

    expect(ids).toContain(IDS.farFoundation);
    const far = result.items.find(
      (item) => item.organizationId === IDS.farFoundation,
    );
    expect(far?.distanceMeters).toBeGreaterThan(100_000);
  });

  it('name + nearby intent excludes far-away matches', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      q: 'Far Search Integration Foundation near me',
      latitude: TEST_LAT,
      longitude: TEST_LNG,
    });
    const ids = result.items.map((item) => item.organizationId);

    expect(ids).not.toContain(IDS.farFoundation);
  });

  it('nearby-only search excludes organizations beyond 100 km', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      latitude: TEST_LAT,
      longitude: TEST_LNG,
      limit: 50,
    });
    const ids = result.items.map((item) => item.organizationId);

    expect(ids).toContain(IDS.nearCafe);
    expect(ids).toContain(IDS.abc);
    expect(ids).not.toContain(IDS.farFoundation);
    expect(ids).not.toContain(IDS.distantHotel);
    expect(ids).not.toContain(IDS.ghost);
    expect(ids).not.toContain(IDS.nameOnly);
  });

  it('organizations with only inactive locations never appear in location-based matching', async () => {
    const nearby = await service.search({
      viewerUserId: IDS.user,
      latitude: TEST_LAT,
      longitude: TEST_LNG,
      limit: 50,
    });
    expect(nearby.items.map((item) => item.organizationId)).not.toContain(
      IDS.ghost,
    );

    const byType = await service.search({
      viewerUserId: IDS.user,
      q: 'Ghost Search Integration NGO',
    });
    const ghost = byType.items.find(
      (item) => item.organizationId === IDS.ghost,
    );
    expect(ghost).toBeDefined();
    expect(ghost?.matchedLocation).toBeNull();
    expect(ghost?.distanceMeters).toBeNull();
  });

  it('organizations without locations can match name search with null matchedLocation', async () => {
    const result = await service.search({
      viewerUserId: IDS.user,
      q: 'Zephyr Name Only Foundation',
    });
    const hit = result.items.find(
      (item) => item.organizationId === IDS.nameOnly,
    );

    expect(hit).toBeDefined();
    expect(hit?.matchedLocation).toBeNull();
    expect(hit?.distanceMeters).toBeNull();
  });

  it('equal-score pagination has no duplicates or skips across pages', async () => {
    const page1 = await service.search({
      viewerUserId: IDS.user,
      q: 'Equal Rank Twin Org',
      limit: 1,
    });

    expect(page1.items).toHaveLength(1);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toEqual(expect.any(String));
    expect(page1.items[0]?.organizationId).toBe(IDS.twinA);

    const page2 = await service.search({
      viewerUserId: IDS.user,
      q: 'Equal Rank Twin Org',
      limit: 1,
      cursor: page1.nextCursor,
    });

    expect(page2.items).toHaveLength(1);
    expect(page2.items[0]?.organizationId).toBe(IDS.twinB);
    expect(page2.items[0]?.organizationId).not.toBe(
      page1.items[0]?.organizationId,
    );
    expect(page1.items[0]?.rankScore).toBe(page2.items[0]?.rankScore);
  });

  it('SQL numeric score safely round-trips through the cursor', async () => {
    const page1 = await service.search({
      viewerUserId: IDS.user,
      q: 'Equal Rank Twin Org',
      limit: 1,
    });
    const intent = parseOrganizationSearchQuery('Equal Rank Twin Org');
    const intentHash = hashOrganizationSearchIntent({
      intent,
      latitude: null,
      longitude: null,
    });
    const decoded = decodeOrganizationSearchCursor({
      cursor: page1.nextCursor!,
      expectedIntentHash: intentHash,
      hmacSecret: CURSOR_SECRET,
    });

    expect(decoded.rankScore).toBe(page1.items[0]?.rankScore);
    expect(decoded.organizationId).toBe(page1.items[0]?.organizationId);

    const page2 = await service.search({
      viewerUserId: IDS.user,
      q: 'Equal Rank Twin Org',
      limit: 1,
      cursor: page1.nextCursor,
    });
    expect(page2.items[0]?.organizationId).toBe(IDS.twinB);
  });
});

const INTEGRATION_USER_EMAIL = 'search-integration@resqgrid.test';
const INTEGRATION_USER_PHONE = '+919999000111';

async function cleanupSearchIntegrationData(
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
        eq(users.id, IDS.user),
        eq(users.email, INTEGRATION_USER_EMAIL),
        eq(users.phone, INTEGRATION_USER_PHONE),
      ),
    );
}

async function seedSearchIntegrationData(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db.insert(users).values({
    id: IDS.user,
    fullName: 'Search Integration User',
    phone: INTEGRATION_USER_PHONE,
    email: INTEGRATION_USER_EMAIL,
    passwordHash: 'integration-test-password-hash',
    platformRole: 'USER',
    status: 'ACTIVE',
    otpVerifiedAt: new Date(),
  });

  await db.insert(organizations).values([
    {
      id: IDS.abc,
      name: 'ABC Search Integration NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
    {
      id: IDS.mumbaiOnly,
      name: 'Mumbai Only Search Integration NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
    {
      id: IDS.ghost,
      name: 'Ghost Search Integration NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
    {
      id: IDS.nameOnly,
      name: 'Zephyr Name Only Foundation',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
    {
      id: IDS.nearCafe,
      name: 'Near Search Integration Cafe Hotel',
      type: 'HOTEL',
      capability: 'DONATE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
    {
      id: IDS.farFoundation,
      name: 'Far Search Integration Foundation',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
    {
      id: IDS.distantHotel,
      name: 'Distant Search Integration Hotel',
      type: 'HOTEL',
      capability: 'DONATE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
    {
      id: IDS.twinA,
      name: 'Equal Rank Twin Org',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
    {
      id: IDS.twinB,
      name: 'Equal Rank Twin Org',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
    {
      id: IDS.shelter,
      name: 'Shelter Search Integration Receiver',
      type: 'SHELTER',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
    {
      id: IDS.foodBusiness,
      name: 'Food Business Search Integration Donor',
      type: 'FOOD_BUSINESS',
      capability: 'DONATE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
    {
      id: IDS.restaurant,
      name: 'Restaurant Search Integration Donor',
      type: 'RESTAURANT',
      capability: 'DONATE',
      status: 'ACTIVE',
      createdByUserId: IDS.user,
      approvedAt: new Date(),
    },
  ]);

  await db.insert(organizationLocations).values([
    {
      id: IDS.abcMumbai,
      organizationId: IDS.abc,
      name: 'ABC Mumbai',
      addressLine1: '1 Marine Drive',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400001',
      country: 'IN',
      location: geographyPointFromCoordinates(TEST_LNG, TEST_LAT),
      isPrimary: true,
      status: 'ACTIVE',
    },
    {
      id: IDS.abcDelhi,
      organizationId: IDS.abc,
      name: 'ABC Delhi',
      addressLine1: '1 CP',
      city: 'Delhi',
      state: 'Delhi',
      postalCode: '110001',
      country: 'IN',
      location: geographyPointFromCoordinates(77.209, 28.6139),
      isPrimary: false,
      status: 'ACTIVE',
    },
    {
      id: IDS.mumbaiOnlyLoc,
      organizationId: IDS.mumbaiOnly,
      name: 'Mumbai Only',
      addressLine1: '2 Andheri',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400053',
      country: 'IN',
      location: geographyPointFromCoordinates(72.8697, 19.1197),
      isPrimary: true,
      status: 'ACTIVE',
    },
    {
      id: IDS.ghostLoc,
      organizationId: IDS.ghost,
      name: 'Ghost Inactive',
      addressLine1: '9 Nowhere',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400001',
      country: 'IN',
      location: geographyPointFromCoordinates(TEST_LNG, TEST_LAT),
      isPrimary: true,
      status: 'INACTIVE',
    },
    {
      id: IDS.nearCafeLoc,
      organizationId: IDS.nearCafe,
      name: 'Near Cafe',
      addressLine1: '3 Nearby St',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400002',
      country: 'IN',
      // ~1.1 km north of TEST point
      location: geographyPointFromCoordinates(72.8777, 19.086),
      isPrimary: true,
      status: 'ACTIVE',
    },
    {
      id: IDS.farFoundationLoc,
      organizationId: IDS.farFoundation,
      name: 'Far HQ',
      addressLine1: '1 Far Rd',
      city: 'Kolkata',
      state: 'West Bengal',
      postalCode: '700001',
      country: 'IN',
      // ~1650 km from Mumbai test point
      location: geographyPointFromCoordinates(88.3639, 22.5726),
      isPrimary: true,
      status: 'ACTIVE',
    },
    {
      id: IDS.distantHotelLoc,
      organizationId: IDS.distantHotel,
      name: 'Distant Hotel',
      addressLine1: '1 Far Hotel',
      city: 'Kolkata',
      state: 'West Bengal',
      postalCode: '700001',
      country: 'IN',
      location: geographyPointFromCoordinates(88.3639, 22.5726),
      isPrimary: true,
      status: 'ACTIVE',
    },
    {
      id: IDS.shelterLoc,
      organizationId: IDS.shelter,
      name: 'Shelter Mumbai',
      addressLine1: '5 Shelter Rd',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400003',
      country: 'IN',
      location: geographyPointFromCoordinates(72.88, 19.08),
      isPrimary: true,
      status: 'ACTIVE',
    },
    {
      id: IDS.foodBusinessLoc,
      organizationId: IDS.foodBusiness,
      name: 'Food Biz Mumbai',
      addressLine1: '6 Food Rd',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400004',
      country: 'IN',
      location: geographyPointFromCoordinates(72.881, 19.081),
      isPrimary: true,
      status: 'ACTIVE',
    },
    {
      id: IDS.restaurantLoc,
      organizationId: IDS.restaurant,
      name: 'Restaurant Mumbai',
      addressLine1: '7 Restaurant Rd',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400005',
      country: 'IN',
      location: geographyPointFromCoordinates(72.882, 19.082),
      isPrimary: true,
      status: 'ACTIVE',
    },
  ]);
}
