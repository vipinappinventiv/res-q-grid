import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { eq, inArray } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import request from 'supertest';
import { App } from 'supertest/types';
import { createValidationPipe } from '../../bootstrap/configure-app';
import {
  ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
  ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
  ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
} from '../../constants/messages.constants';
import { DatabaseService as DatabaseServiceToken } from '../../database/database.service';
import { geographyPointFromCoordinates } from '../../database/geography-point';
import * as schema from '../../database/schema';
import {
  memberships,
  organizationLocations,
  organizations,
  users,
} from '../../database/schema';
import { RateLimitGuard } from '../../common/rate-limit/rate-limit.guard';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { OrganizationMembersService } from './members/organization-members.service';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';
import { OrganizationSearchService } from './search/organization-search.service';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';

const IDS = {
  owner: '13111111-1111-4111-8111-111111111111',
  admin: '13111111-1111-4111-8111-111111111112',
  manager: '13111111-1111-4111-8111-111111111113',
  operator: '13111111-1111-4111-8111-111111111114',
  member: '13111111-1111-4111-8111-111111111115',
  outsider: '13111111-1111-4111-8111-111111111116',
  org: '13222222-2222-4222-8222-222222222222',
  suspendedOrg: '13222222-2222-4222-8222-222222222223',
  primaryLoc: '13777777-7777-4777-8777-777777777701',
  secondaryLoc: '13777777-7777-4777-8777-777777777702',
} as const;

const USER_IDS = [
  IDS.owner,
  IDS.admin,
  IDS.manager,
  IDS.operator,
  IDS.member,
  IDS.outsider,
] as const;

const ORG_IDS = [IDS.org, IDS.suspendedOrg] as const;

describe('Organization location HTTP authorization', () => {
  let app: INestApplication;
  let client: Sql;
  let db: PostgresJsDatabase<typeof schema>;
  let authContext: AuthenticatedSessionContext | undefined;

  beforeAll(async () => {
    client = postgres(DATABASE_URL, { max: 10 });
    db = drizzle(client, { schema });
    await client`SELECT 1`;
    await cleanup(db);
    await seed(db);

    const sessionAuthStub: CanActivate = {
      canActivate(context: ExecutionContext): boolean {
        const req = context.switchToHttp().getRequest<{
          auth?: AuthenticatedSessionContext;
        }>();
        if (authContext === undefined) {
          throw new UnauthorizedException(SESSION_UNAUTHORIZED_MESSAGE);
        }
        req.auth = authContext;
        return true;
      },
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [OrganizationsController],
      providers: [
        OrganizationsService,
        {
          provide: DatabaseServiceToken,
          useValue: { db },
        },
        { provide: OrganizationSearchService, useValue: {} },
        { provide: OrganizationMembersService, useValue: {} },
      ],
    })
      .overrideGuard(SessionAuthGuard)
      .useValue(sessionAuthStub)
      .overrideGuard(RateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createValidationPipe());
    await app.init();
  }, 60_000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (db) {
      await cleanup(db);
    }
    if (client) {
      await client.end({ timeout: 5 });
    }
  }, 60_000);

  beforeEach(async () => {
    authContext = undefined;
    await db
      .delete(organizationLocations)
      .where(inArray(organizationLocations.organizationId, [...ORG_IDS]));
    await db
      .update(organizations)
      .set({ status: 'ACTIVE', updatedAt: new Date() })
      .where(eq(organizations.id, IDS.org));
    await db
      .update(organizations)
      .set({ status: 'SUSPENDED', updatedAt: new Date() })
      .where(eq(organizations.id, IDS.suspendedOrg));
    await seedLocations(db);
  });

  it('returns 401 when the session is missing', async () => {
    const response = await request(app.getHttpServer() as App)
      .get(`/organizations/${IDS.org}/locations`)
      .expect(401);
    expect(response.body).toMatchObject({
      message: SESSION_UNAUTHORIZED_MESSAGE,
      statusCode: 401,
    });
  });

  it.each([
    ['OWNER', IDS.owner],
    ['ADMIN', IDS.admin],
    ['MANAGER', IDS.manager],
    ['OPERATOR', IDS.operator],
  ] as const)(
    'allows %s to list, edit, and delete locations',
    async (_role, userId) => {
      authContext = authFor(userId);

      await request(app.getHttpServer() as App)
        .get(`/organizations/${IDS.org}/locations`)
        .expect(200);

      await request(app.getHttpServer() as App)
        .patch(`/organizations/${IDS.org}/locations/${IDS.secondaryLoc}`)
        .send({ name: `${userId}-updated` })
        .expect(200);

      await request(app.getHttpServer() as App)
        .delete(`/organizations/${IDS.org}/locations/${IDS.secondaryLoc}`)
        .expect(200);
    },
  );

  it('allows MEMBER to read and rejects MEMBER mutations with 403', async () => {
    authContext = authFor(IDS.member);

    await request(app.getHttpServer() as App)
      .get(`/organizations/${IDS.org}/locations`)
      .expect(200);
    await request(app.getHttpServer() as App)
      .get(`/organizations/${IDS.org}/locations/${IDS.primaryLoc}`)
      .expect(200);

    const update = await request(app.getHttpServer() as App)
      .patch(`/organizations/${IDS.org}/locations/${IDS.primaryLoc}`)
      .send({ name: 'Nope' })
      .expect(403);
    expect(update.body).toMatchObject({
      message: ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
    });

    await request(app.getHttpServer() as App)
      .delete(`/organizations/${IDS.org}/locations/${IDS.secondaryLoc}`)
      .expect(403);
  });

  it('returns 404 for outsiders and SUPER_ADMIN without membership', async () => {
    authContext = authFor(IDS.outsider, 'SUPER_ADMIN');

    const response = await request(app.getHttpServer() as App)
      .get(`/organizations/${IDS.org}/locations`)
      .expect(404);
    expect(response.body).toMatchObject({
      message: ORGANIZATION_NOT_FOUND_MESSAGE,
    });
  });

  it('returns 400 for invalid UUIDs and invalid bodies', async () => {
    authContext = authFor(IDS.owner);

    await request(app.getHttpServer() as App)
      .get('/organizations/not-a-uuid/locations')
      .expect(400);
    await request(app.getHttpServer() as App)
      .patch(`/organizations/${IDS.org}/locations/${IDS.primaryLoc}`)
      .send({})
      .expect(400);
    await request(app.getHttpServer() as App)
      .patch(`/organizations/${IDS.org}/locations/${IDS.primaryLoc}`)
      .send({ latitude: 120 })
      .expect(400);
    const unknown = await request(app.getHttpServer() as App)
      .patch(`/organizations/${IDS.org}/locations/${IDS.primaryLoc}`)
      .send({ isPrimary: false })
      .expect(400);
    expect(unknown.body).toMatchObject({ statusCode: 400 });
  });

  it('returns 409 for suspended organizations and last-location deletion', async () => {
    authContext = authFor(IDS.owner);

    await db.insert(organizationLocations).values({
      organizationId: IDS.suspendedOrg,
      name: 'Suspended loc',
      addressLine1: '1 Test Road',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400001',
      country: 'IN',
      location: geographyPointFromCoordinates(72.8777, 19.076),
      isPrimary: true,
      status: 'ACTIVE',
    });
    const [suspendedLoc] = await db
      .select({ id: organizationLocations.id })
      .from(organizationLocations)
      .where(eq(organizationLocations.organizationId, IDS.suspendedOrg));

    const suspended = await request(app.getHttpServer() as App)
      .patch(`/organizations/${IDS.suspendedOrg}/locations/${suspendedLoc.id}`)
      .send({ name: 'Nope' })
      .expect(409);
    expect(suspended.body).toMatchObject({
      message: ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE,
    });

    await request(app.getHttpServer() as App)
      .delete(`/organizations/${IDS.org}/locations/${IDS.secondaryLoc}`)
      .expect(200);
    const last = await request(app.getHttpServer() as App)
      .delete(`/organizations/${IDS.org}/locations/${IDS.primaryLoc}`)
      .expect(409);
    expect(last.body).toMatchObject({
      message: ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
    });
  });
});

function authFor(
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
      phone: '+91999801300',
      platformRole,
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };
}

async function seed(db: PostgresJsDatabase<typeof schema>): Promise<void> {
  await db.insert(users).values(
    USER_IDS.map((id, index) => ({
      id,
      fullName: `HTTP Location User ${index + 1}`,
      email: `org-location-http-${index + 1}@resqgrid.test`,
      phone: `+9199980130${index + 1}`,
      passwordHash: 'hash',
      platformRole: 'USER' as const,
      status: 'ACTIVE' as const,
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    })),
  );
  await db.insert(organizations).values([
    {
      id: IDS.org,
      name: 'HTTP Location NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'ACTIVE',
      createdByUserId: IDS.owner,
      approvedAt: new Date('2026-01-02T00:00:00.000Z'),
      approvedByUserId: IDS.owner,
    },
    {
      id: IDS.suspendedOrg,
      name: 'HTTP Suspended Location NGO',
      type: 'NGO',
      capability: 'RECEIVE',
      status: 'SUSPENDED',
      createdByUserId: IDS.owner,
      approvedAt: new Date('2026-01-02T00:00:00.000Z'),
      approvedByUserId: IDS.owner,
    },
  ]);
  await db.insert(memberships).values(
    ORG_IDS.flatMap((organizationId) => [
      {
        userId: IDS.owner,
        organizationId,
        role: 'OWNER' as const,
        status: 'ACTIVE' as const,
      },
      {
        userId: IDS.admin,
        organizationId,
        role: 'ADMIN' as const,
        status: 'ACTIVE' as const,
      },
      {
        userId: IDS.manager,
        organizationId,
        role: 'MANAGER' as const,
        status: 'ACTIVE' as const,
      },
      {
        userId: IDS.operator,
        organizationId,
        role: 'OPERATOR' as const,
        status: 'ACTIVE' as const,
      },
      {
        userId: IDS.member,
        organizationId,
        role: 'MEMBER' as const,
        status: 'ACTIVE' as const,
      },
    ]),
  );
}

async function seedLocations(
  db: PostgresJsDatabase<typeof schema>,
): Promise<void> {
  await db.insert(organizationLocations).values([
    {
      id: IDS.primaryLoc,
      organizationId: IDS.org,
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
      id: IDS.secondaryLoc,
      organizationId: IDS.org,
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
}

async function cleanup(db: PostgresJsDatabase<typeof schema>): Promise<void> {
  await db
    .delete(organizationLocations)
    .where(inArray(organizationLocations.organizationId, [...ORG_IDS]));
  await db
    .delete(memberships)
    .where(inArray(memberships.organizationId, [...ORG_IDS]));
  await db.delete(organizations).where(inArray(organizations.id, [...ORG_IDS]));
  await db.delete(users).where(inArray(users.id, [...USER_IDS]));
}
