import { NotFoundException } from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres, { type Sql } from 'postgres';
import { ORGANIZATION_NOT_FOUND_MESSAGE } from '../../../constants/messages.constants';
import type {
  Database,
  DatabaseTransaction,
} from '../../../database/database.service';
import { MembershipRepository } from '../../../database/repositories/membership.repository';
import { OrganizationRepository } from '../../../database/repositories/organization.repository';
import { resolveEnvFilePath } from '../../../config/env-file';
import * as schema from '../../../database/schema';
import { OrganizationAccessService } from './organization-access.service';

/**
 * Repositories and access checks against a scratch database created on the
 * TEST_DATABASE_URL server and dropped afterwards. It never writes to the
 * TEST_DATABASE_URL database itself.
 */
const REPOSITORY_ROOT = resolve(__dirname, '../../../..');
const DATABASE_URL = requireDisposableDatabaseUrl();
const MIGRATIONS = resolve(REPOSITORY_ROOT, 'drizzle');

const MEMBER_ID = '4d000000-0000-4000-8000-000000000001';
const FORMER_MEMBER_ID = '4d000000-0000-4000-8000-000000000002';
const DONOR_ORG_ID = '4d000000-0000-4000-8000-000000000011';
const RECEIVER_ORG_ID = '4d000000-0000-4000-8000-000000000012';
const MEMBERSHIP_ID = '4d000000-0000-4000-8000-000000000021';
const MISSING_ID = '4d000000-0000-4000-8000-0000000000ff';
const LOCK_NOT_AVAILABLE = '55P03';

class Rollback extends Error {}

describe('Organization access foundation (PostgreSQL)', () => {
  const databaseName = `resqgrid_org_access_it_${Date.now()}`;
  let admin: Sql;
  let client: Sql;
  let db: Database;
  const organizationRepository = new OrganizationRepository();
  const membershipRepository = new MembershipRepository();
  const access = new OrganizationAccessService(
    organizationRepository,
    membershipRepository,
  );

  beforeAll(async () => {
    admin = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
    await admin.unsafe(`CREATE DATABASE "${databaseName}"`);
    const url = new URL(DATABASE_URL);
    url.pathname = `/${databaseName}`;

    client = postgres(url.toString(), { max: 4, onnotice: () => {} });
    db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS });
    await seed(client);
  }, 60_000);

  afterAll(async () => {
    await client?.end({ timeout: 5 });
    await admin.unsafe(
      `DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`,
    );
    await admin.end({ timeout: 5 });
  }, 60_000);

  /** Runs `body` in a transaction that is always rolled back. */
  const inRolledBackTransaction = async (
    body: (tx: DatabaseTransaction) => Promise<void>,
  ) => {
    await expect(
      db.transaction(async (tx) => {
        await body(tx);
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
  };

  const tryLockOrganization = (id: string) =>
    client`select id from organizations where id = ${id} for update nowait`;
  const tryLockMembership = (id: string) =>
    client`select id from memberships where id = ${id} for update nowait`;

  describe('OrganizationRepository', () => {
    it('finds an organization by id', async () => {
      await expect(
        organizationRepository.findById(db, DONOR_ORG_ID),
      ).resolves.toEqual({
        id: DONOR_ORG_ID,
        name: 'Access IT Restaurant',
        type: 'RESTAURANT',
        capability: 'DONATE',
        status: 'ACTIVE',
        approvedAt: null,
      });
      await expect(
        organizationRepository.findById(db, MISSING_ID),
      ).resolves.toBeUndefined();
    });

    it('lockById holds a row lock until the transaction ends; findById does not', async () => {
      await inRolledBackTransaction(async (tx) => {
        await organizationRepository.findById(tx, RECEIVER_ORG_ID);
        await expect(
          tryLockOrganization(RECEIVER_ORG_ID),
        ).resolves.toHaveLength(1);

        await expect(
          organizationRepository.lockById(tx, DONOR_ORG_ID),
        ).resolves.toMatchObject({ id: DONOR_ORG_ID });
        await expect(tryLockOrganization(DONOR_ORG_ID)).rejects.toMatchObject({
          code: LOCK_NOT_AVAILABLE,
        });
      });

      await expect(tryLockOrganization(DONOR_ORG_ID)).resolves.toHaveLength(1);
    });
  });

  describe('MembershipRepository', () => {
    it('finds only the ACTIVE membership of the user in that organization', async () => {
      await expect(
        membershipRepository.findActive(db, MEMBER_ID, DONOR_ORG_ID),
      ).resolves.toEqual({
        id: MEMBERSHIP_ID,
        userId: MEMBER_ID,
        organizationId: DONOR_ORG_ID,
        role: 'ADMIN',
      });
      await expect(
        membershipRepository.findActive(db, FORMER_MEMBER_ID, DONOR_ORG_ID),
      ).resolves.toBeUndefined();
      await expect(
        membershipRepository.findActive(db, MEMBER_ID, RECEIVER_ORG_ID),
      ).resolves.toBeUndefined();
    });

    it('reads uncommitted rows only through the transaction it is given', async () => {
      await inRolledBackTransaction(async (tx) => {
        await tx.insert(schema.memberships).values({
          userId: MEMBER_ID,
          organizationId: RECEIVER_ORG_ID,
          role: 'MEMBER',
          status: 'ACTIVE',
        });

        await expect(
          membershipRepository.findActive(tx, MEMBER_ID, RECEIVER_ORG_ID),
        ).resolves.toMatchObject({ role: 'MEMBER' });
        await expect(
          membershipRepository.findActive(db, MEMBER_ID, RECEIVER_ORG_ID),
        ).resolves.toBeUndefined();
      });

      await expect(
        membershipRepository.findActive(db, MEMBER_ID, RECEIVER_ORG_ID),
      ).resolves.toBeUndefined();
    });

    it('lockActive holds a row lock on the membership', async () => {
      await inRolledBackTransaction(async (tx) => {
        await expect(
          membershipRepository.lockActive(tx, MEMBER_ID, DONOR_ORG_ID),
        ).resolves.toMatchObject({ id: MEMBERSHIP_ID });
        await expect(tryLockMembership(MEMBERSHIP_ID)).rejects.toMatchObject({
          code: LOCK_NOT_AVAILABLE,
        });
      });
    });
  });

  describe('OrganizationAccessService', () => {
    it('requireActiveMember returns the context for an active member', async () => {
      const context = await access.requireActiveMember(
        db,
        MEMBER_ID,
        DONOR_ORG_ID,
      );

      expect(context.organization).toMatchObject({
        id: DONOR_ORG_ID,
        status: 'ACTIVE',
        capability: 'DONATE',
      });
      expect(context.membership).toMatchObject({
        id: MEMBERSHIP_ID,
        role: 'ADMIN',
      });
    });

    it('requireActiveMember returns the same 404 for a former member and a missing organization', async () => {
      const notFound = new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);

      await expect(
        access.requireActiveMember(db, FORMER_MEMBER_ID, DONOR_ORG_ID),
      ).rejects.toThrow(notFound);
      await expect(
        access.requireActiveMember(db, MEMBER_ID, MISSING_ID),
      ).rejects.toThrow(notFound);
    });

    it('lockActiveMember locks the organization but not the membership by default', async () => {
      await inRolledBackTransaction(async (tx) => {
        await access.lockActiveMember(tx, MEMBER_ID, DONOR_ORG_ID);

        await expect(tryLockOrganization(DONOR_ORG_ID)).rejects.toMatchObject({
          code: LOCK_NOT_AVAILABLE,
        });
        await expect(tryLockMembership(MEMBERSHIP_ID)).resolves.toHaveLength(1);
      });
    });

    it('lockActiveMember also locks the membership when asked', async () => {
      await inRolledBackTransaction(async (tx) => {
        await access.lockActiveMember(tx, MEMBER_ID, DONOR_ORG_ID, {
          lockMembership: true,
        });

        await expect(tryLockOrganization(DONOR_ORG_ID)).rejects.toMatchObject({
          code: LOCK_NOT_AVAILABLE,
        });
        await expect(tryLockMembership(MEMBERSHIP_ID)).rejects.toMatchObject({
          code: LOCK_NOT_AVAILABLE,
        });
      });
    });
  });
});

/**
 * Requires TEST_DATABASE_URL and refuses any server used by DATABASE_URL or
 * by the development, QA or production env files, because this suite creates
 * and drops a database on that server.
 */
function requireDisposableDatabaseUrl(): string {
  const value = process.env.TEST_DATABASE_URL?.trim();
  if (!value) {
    throw new Error(
      'TEST_DATABASE_URL must point to a disposable PostgreSQL server.',
    );
  }

  const target = serverOf(value);
  refuseSameServer(target, process.env.DATABASE_URL?.trim(), 'DATABASE_URL');
  for (const nodeEnv of ['development', 'qa', 'production']) {
    for (const file of resolveEnvFilePath(nodeEnv)) {
      const path = resolve(REPOSITORY_ROOT, file);
      if (!existsSync(path)) {
        continue;
      }
      const appUrl = parseEnv(readFileSync(path, 'utf8')).DATABASE_URL;
      refuseSameServer(target, appUrl, file);
    }
  }
  return value;
}

/** `source` names where `appUrl` came from; the URL itself is never shown. */
function refuseSameServer(
  target: string,
  appUrl: string | undefined,
  source: string,
): void {
  if (appUrl && serverOf(appUrl) === target) {
    throw new Error(
      `TEST_DATABASE_URL uses the same server as ${source}; use a disposable server.`,
    );
  }
}

function serverOf(databaseUrl: string): string {
  const { hostname, port } = new URL(databaseUrl);
  const host = ['127.0.0.1', '::1', '[::1]'].includes(hostname)
    ? 'localhost'
    : hostname;
  return `${host}:${port || '5432'}`;
}

async function seed(client: Sql): Promise<void> {
  await client`
    insert into users (id, full_name, phone, email, password_hash) values
      (${MEMBER_ID}, 'Access Member', '+14155557201', 'access.member@resqgrid.test', 'h'),
      (${FORMER_MEMBER_ID}, 'Access Former', '+14155557202', 'access.former@resqgrid.test', 'h')`;
  await client`
    insert into organizations (id, name, type, capability, status, created_by_user_id) values
      (${DONOR_ORG_ID}, 'Access IT Restaurant', 'RESTAURANT', 'DONATE', 'ACTIVE', ${MEMBER_ID}),
      (${RECEIVER_ORG_ID}, 'Access IT NGO', 'NGO', 'RECEIVE', 'PENDING_VERIFICATION', ${MEMBER_ID})`;
  await client`
    insert into memberships (id, user_id, organization_id, role, status, ended_at) values
      (${MEMBERSHIP_ID}, ${MEMBER_ID}, ${DONOR_ORG_ID}, 'ADMIN', 'ACTIVE', null),
      (gen_random_uuid(), ${FORMER_MEMBER_ID}, ${DONOR_ORG_ID}, 'MEMBER', 'INACTIVE', now())`;
}
