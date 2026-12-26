import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { resolve } from 'node:path';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres, { type Sql } from 'postgres';
import request from 'supertest';
import { App } from 'supertest/types';
import { ResponseInterceptor } from '../../../common/response/response.interceptor';
import { hashSessionToken } from '../../../common/session/session-token';
import {
  DONATION_CATALOG_OPTIONS_FETCHED_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
} from '../../../constants/messages.constants';
import {
  DatabaseService,
  type Database,
} from '../../../database/database.service';
import * as schema from '../../../database/schema';
import { donationCatalogOptions } from '../../../database/schema';
import {
  DONATION_CATALOG_SEED_DEPENDENT_OPTIONS,
  DONATION_CATALOG_SEED_OPTIONS,
  seedDonationCatalogOptions,
} from '../../../database/seeds/donation-catalog-options.seed';
import { SessionAuthGuard } from '../../auth/session-auth.guard';
import { DonationsController } from '../donations.controller';
import { DonationCatalogService } from './donation-catalog.service';

/**
 * Seed and catalog API against a scratch database created on the DATABASE_URL
 * server and dropped afterwards. It never writes to the DATABASE_URL database.
 */
const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';
const MIGRATIONS = resolve(__dirname, '../../../../drizzle');

const SEEDED_TOTAL =
  DONATION_CATALOG_SEED_OPTIONS.length +
  DONATION_CATALOG_SEED_DEPENDENT_OPTIONS.length;
const USER_ID = '3c000000-0000-4000-8000-000000000001';
const VALID_TOKEN = 'catalog-it-valid-session-token';
const REVOKED_TOKEN = 'catalog-it-revoked-session-token';

describe('Donation catalog seed and API (PostgreSQL)', () => {
  const databaseName = `resqgrid_catalog_it_${Date.now()}`;
  let admin: Sql;
  let client: Sql;
  let db: Database;
  let service: DonationCatalogService;
  let app: INestApplication;

  beforeAll(async () => {
    admin = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
    await admin.unsafe(`CREATE DATABASE "${databaseName}"`);
    const url = new URL(DATABASE_URL);
    url.pathname = `/${databaseName}`;

    client = postgres(url.toString(), { max: 6, onnotice: () => {} });
    db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS });
    await seedSessions(client);

    const database = { db } as unknown as DatabaseService;
    service = new DonationCatalogService(database);

    const moduleRef = await Test.createTestingModule({
      controllers: [DonationsController],
      providers: [
        SessionAuthGuard,
        { provide: DatabaseService, useValue: database },
        { provide: DonationCatalogService, useValue: service },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));
    await app.init();
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await client?.end({ timeout: 5 });
    await admin.unsafe(
      `DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`,
    );
    await admin.end({ timeout: 5 });
  }, 60_000);

  beforeEach(async () => {
    await client`delete from donation_catalog_options`;
  });

  const catalogRows = () =>
    db
      .select()
      .from(donationCatalogOptions)
      .orderBy(
        asc(donationCatalogOptions.category),
        asc(donationCatalogOptions.value),
      );

  const insertOption = (
    values: Partial<typeof donationCatalogOptions.$inferInsert> &
      Pick<
        typeof donationCatalogOptions.$inferInsert,
        'category' | 'fieldKey' | 'value'
      >,
  ) =>
    db
      .insert(donationCatalogOptions)
      .values({ label: values.value, ...values });

  describe('seed', () => {
    it('inserts every approved option on an empty catalog', async () => {
      await expect(seedDonationCatalogOptions(db)).resolves.toEqual({
        inserted: SEEDED_TOTAL,
        updated: 0,
        unchanged: 0,
      });

      const counts = await client<{ key: string; count: number }[]>`
        select category || ':' || field_key as key, count(*)::int as count
        from donation_catalog_options where is_active
        group by category, field_key order by 1`;
      expect(
        Object.fromEntries(counts.map((row) => [row.key, row.count])),
      ).toEqual({
        'CLOTHING:age_group': 5,
        'CLOTHING:condition': 4,
        'CLOTHING:item_type': 11,
        'CLOTHING:season': 4,
        'CLOTHING:size': 52,
        'CLOTHING:suitable_for': 3,
        'CLOTHING:unit': 1,
        'FOOD:dietary_type': 3,
        'FOOD:food_type': 3,
        'FOOD:storage_condition': 3,
        'FOOD:unit': 4,
        'PUJA:condition': 2,
        'PUJA:material_type': 9,
        'PUJA:unit': 4,
      });

      const units = (await catalogRows())
        .filter((row) => row.fieldKey === 'unit')
        .map(({ category, value, label, sortOrder, quantityPrecision }) => ({
          category,
          value,
          label,
          sortOrder,
          quantityPrecision,
        }));
      expect(units).toEqual([
        unitRow('FOOD', 'KG', 'Kg', 1, 3),
        unitRow('FOOD', 'LITRE', 'Litres', 2, 2),
        unitRow('FOOD', 'PACKET', 'Packets', 4, 0),
        unitRow('FOOD', 'PIECE', 'Pieces', 3, 0),
        unitRow('CLOTHING', 'PIECE', 'Pieces', 1, 0),
        unitRow('PUJA', 'KG', 'Kg', 1, 3),
        unitRow('PUJA', 'LITRE', 'Litres', 2, 2),
        unitRow('PUJA', 'PACKET', 'Packets', 4, 0),
        unitRow('PUJA', 'PIECE', 'Pieces', 3, 0),
      ]);
    });

    it('upgrades rows from the earlier unit-only seed in place', async () => {
      const previous = await db
        .insert(donationCatalogOptions)
        .values([
          oldUnit('FOOD', 'KG', 'Kg', 1, 3),
          oldUnit('FOOD', 'LITRE', 'Litres', 2, 2),
          oldUnit('FOOD', 'PIECE', 'Pieces', 4, 0),
          oldUnit('CLOTHING', 'PIECE', 'Pieces', 4, 0),
        ])
        .returning();

      await expect(seedDonationCatalogOptions(db)).resolves.toEqual({
        inserted: SEEDED_TOTAL - 4,
        updated: 2,
        unchanged: 2,
      });

      const rows = await catalogRows();
      for (const old of previous) {
        const now = rows.find(
          (row) =>
            row.category === old.category &&
            row.fieldKey === old.fieldKey &&
            row.value === old.value,
        );
        expect(now?.id).toBe(old.id);
      }
      expect(
        rows.find((row) => row.category === 'FOOD' && row.value === 'PIECE')
          ?.sortOrder,
      ).toBe(3);
      expect(
        rows.find((row) => row.category === 'CLOTHING' && row.value === 'PIECE')
          ?.sortOrder,
      ).toBe(1);
    });

    it('is idempotent: a second run changes no row', async () => {
      await seedDonationCatalogOptions(db);
      const before = await catalogRows();

      await expect(seedDonationCatalogOptions(db)).resolves.toEqual({
        inserted: 0,
        updated: 0,
        unchanged: SEEDED_TOTAL,
      });

      expect(await catalogRows()).toEqual(before);
    });

    it('does not create duplicates when two seeds run concurrently', async () => {
      await Promise.all([
        seedDonationCatalogOptions(db),
        seedDonationCatalogOptions(db),
      ]);

      expect(await catalogRows()).toHaveLength(SEEDED_TOTAL);
    });

    it('realigns a drifted label in place, keeping the row id', async () => {
      await seedDonationCatalogOptions(db);
      const [kg] = await db
        .update(donationCatalogOptions)
        .set({ label: 'Kilogram' })
        .where(
          and(
            eq(donationCatalogOptions.category, 'FOOD'),
            eq(donationCatalogOptions.value, 'KG'),
          ),
        )
        .returning();

      await expect(seedDonationCatalogOptions(db)).resolves.toMatchObject({
        inserted: 0,
        updated: 1,
      });

      const [after] = await db
        .select()
        .from(donationCatalogOptions)
        .where(eq(donationCatalogOptions.id, kg.id));
      expect(after.label).toBe('Kg');
      expect(after.updatedAt.getTime()).toBeGreaterThanOrEqual(
        kg.updatedAt.getTime(),
      );
    });

    it('keeps deactivated options inactive and preserves unrelated rows', async () => {
      await seedDonationCatalogOptions(db);
      const deactivated = await db
        .update(donationCatalogOptions)
        .set({ isActive: false })
        .where(
          inArray(donationCatalogOptions.value, ['LITRE', 'SAREE', 'GARLAND']),
        )
        .returning({ id: donationCatalogOptions.id });
      await insertOption({
        category: 'PUJA',
        fieldKey: 'condition',
        value: 'EXISTING',
      });

      await seedDonationCatalogOptions(db);

      const rows = await catalogRows();
      expect(deactivated).toHaveLength(4);
      for (const { id } of deactivated) {
        expect(rows.find((row) => row.id === id)?.isActive).toBe(false);
      }
      expect(rows.some((row) => row.value === 'EXISTING')).toBe(true);
    });

    it('links every size to its item type with a plain label', async () => {
      await seedDonationCatalogOptions(db);

      const sizes = await client<
        { value: string; label: string; parent_value: string }[]
      >`
        select s.value, s.label, p.value as parent_value
        from donation_catalog_options s
        join donation_catalog_options p on p.id = s.parent_option_id
        where s.category = 'CLOTHING' and s.field_key = 'size'
          and p.category = 'CLOTHING' and p.field_key = 'item_type'
        order by s.sort_order`;

      expect(sizes).toEqual(
        DONATION_CATALOG_SEED_DEPENDENT_OPTIONS.map((option) => ({
          value: option.value,
          label: option.label,
          parent_value: option.parentValue,
        })),
      );
    });

    it('keeps size ids and parents stable when re-seeded, without reactivating rows', async () => {
      await seedDonationCatalogOptions(db);
      const sizeRows = () =>
        db
          .select()
          .from(donationCatalogOptions)
          .where(
            and(
              eq(donationCatalogOptions.category, 'CLOTHING'),
              eq(donationCatalogOptions.fieldKey, 'size'),
            ),
          )
          .orderBy(asc(donationCatalogOptions.value));
      const before = await sizeRows();
      await db
        .update(donationCatalogOptions)
        .set({ isActive: false })
        .where(
          and(
            eq(donationCatalogOptions.category, 'CLOTHING'),
            inArray(donationCatalogOptions.value, ['SHIRT', 'SHIRT_M']),
          ),
        );

      await seedDonationCatalogOptions(db);

      const after = await sizeRows();
      expect(
        after.map(({ id, parentOptionId }) => ({ id, parentOptionId })),
      ).toEqual(
        before.map(({ id, parentOptionId }) => ({ id, parentOptionId })),
      );
      const inactive = await db
        .select({ value: donationCatalogOptions.value })
        .from(donationCatalogOptions)
        .where(eq(donationCatalogOptions.isActive, false))
        .orderBy(asc(donationCatalogOptions.value));
      expect(inactive.map((row) => row.value)).toEqual(['SHIRT', 'SHIRT_M']);
    });

    it('restores a size whose parent link drifted', async () => {
      await seedDonationCatalogOptions(db);
      const idOf = async (value: string) => {
        const [row] = await db
          .select({ id: donationCatalogOptions.id })
          .from(donationCatalogOptions)
          .where(
            and(
              eq(donationCatalogOptions.category, 'CLOTHING'),
              eq(donationCatalogOptions.value, value),
            ),
          );
        return row.id;
      };
      await db
        .update(donationCatalogOptions)
        .set({ parentOptionId: await idOf('JEANS') })
        .where(eq(donationCatalogOptions.id, await idOf('SHIRT_M')));

      await expect(seedDonationCatalogOptions(db)).resolves.toMatchObject({
        inserted: 0,
        updated: 1,
      });

      const [shirtM] = await db
        .select()
        .from(donationCatalogOptions)
        .where(eq(donationCatalogOptions.id, await idOf('SHIRT_M')));
      expect(shirtM.parentOptionId).toBe(await idOf('SHIRT'));
    });
  });

  describe('listActiveOptions', () => {
    it('returns the seeded units with precision and an empty PUJA freshness list', async () => {
      await seedDonationCatalogOptions(db);

      const { categories } = await service.listActiveOptions();

      const unitsOf = (category: 'FOOD' | 'CLOTHING' | 'PUJA') =>
        categories[category].fields.unit.map(
          ({ value, label, quantityPrecision }) => ({
            value,
            label,
            quantityPrecision,
          }),
        );
      const fourUnits = [
        { value: 'KG', label: 'Kg', quantityPrecision: 3 },
        { value: 'LITRE', label: 'Litres', quantityPrecision: 2 },
        { value: 'PIECE', label: 'Pieces', quantityPrecision: 0 },
        { value: 'PACKET', label: 'Packets', quantityPrecision: 0 },
      ];
      expect(unitsOf('FOOD')).toEqual(fourUnits);
      expect(unitsOf('CLOTHING')).toEqual([
        { value: 'PIECE', label: 'Pieces', quantityPrecision: 0 },
      ]);
      expect(unitsOf('PUJA')).toEqual(fourUnits);
      expect(categories.PUJA.fields.freshness).toEqual([]);
      expect(categories.CLOTHING.fields.size).toHaveLength(52);
      expect(
        categories.CLOTHING.fields.itemType
          .filter((option) => option.requiresSize === false)
          .map((option) => option.value),
      ).toEqual(['SAREE', 'BLANKET', 'OTHER']);
      expect(
        categories.FOOD.fields.foodType.every(
          (option) =>
            option.quantityPrecision === null && option.requiresSize === null,
        ),
      ).toBe(true);
    });

    it('excludes inactive options', async () => {
      await insertOption({
        category: 'FOOD',
        fieldKey: 'unit',
        value: 'KG',
        quantityPrecision: 3,
      });
      await insertOption({
        category: 'FOOD',
        fieldKey: 'unit',
        value: 'CRATE',
        quantityPrecision: 0,
        isActive: false,
      });

      const { categories } = await service.listActiveOptions();

      expect(categories.FOOD.fields.unit.map((option) => option.value)).toEqual(
        ['KG'],
      );
    });

    it('groups by category and field, ordered by sort order then label', async () => {
      await insertOption({
        category: 'CLOTHING',
        fieldKey: 'season',
        value: 'B',
        label: 'Beta',
        sortOrder: 2,
      });
      await insertOption({
        category: 'CLOTHING',
        fieldKey: 'season',
        value: 'Z',
        label: 'Zeta',
        sortOrder: 1,
      });
      await insertOption({
        category: 'CLOTHING',
        fieldKey: 'season',
        value: 'A',
        label: 'Alpha',
        sortOrder: 2,
      });
      await insertOption({ category: 'PUJA', fieldKey: 'season', value: 'X' });

      const { categories } = await service.listActiveOptions();

      expect(
        categories.CLOTHING.fields.season.map((option) => option.value),
      ).toEqual(['Z', 'A', 'B']);
      expect(Object.keys(categories.PUJA.fields)).not.toContain('season');
    });

    describe('dependent options', () => {
      const insertParent = async (value: string, isActive: boolean) => {
        const [parent] = await insertOption({
          category: 'CLOTHING',
          fieldKey: 'item_type',
          value,
          requiresSize: true,
          isActive,
        }).returning();
        return parent;
      };
      const sizeValues = async () =>
        (await service.listActiveOptions()).categories.CLOTHING.fields.size.map(
          (option) => option.value,
        );

      it('returns an active child of an active parent', async () => {
        const parent = await insertParent('ACTIVE_PARENT', true);
        await insertOption({
          category: 'CLOTHING',
          fieldKey: 'size',
          value: 'ACTIVE_CHILD',
          parentOptionId: parent.id,
        });

        const { categories } = await service.listActiveOptions();

        expect(categories.CLOTHING.fields.size).toEqual([
          expect.objectContaining({
            value: 'ACTIVE_CHILD',
            parentOptionId: parent.id,
          }),
        ]);
      });

      it('excludes an active child of an inactive parent', async () => {
        const parent = await insertParent('INACTIVE_PARENT', false);
        await insertOption({
          category: 'CLOTHING',
          fieldKey: 'size',
          value: 'ORPHANED_CHILD',
          parentOptionId: parent.id,
        });

        expect(await sizeValues()).toEqual([]);
      });

      it('excludes an inactive child of an active parent', async () => {
        const parent = await insertParent('ACTIVE_PARENT', true);
        await insertOption({
          category: 'CLOTHING',
          fieldKey: 'size',
          value: 'INACTIVE_CHILD',
          parentOptionId: parent.id,
          isActive: false,
        });

        expect(await sizeValues()).toEqual([]);
      });

      it('applies the parent rule to dependent options of any category', async () => {
        const [cooked] = await insertOption({
          category: 'FOOD',
          fieldKey: 'food_type',
          value: 'COOKED',
          isActive: false,
        }).returning();
        await insertOption({
          category: 'FOOD',
          fieldKey: 'storage_condition',
          value: 'HOT_HOLDING',
          parentOptionId: cooked.id,
        });
        await insertOption({
          category: 'FOOD',
          fieldKey: 'storage_condition',
          value: 'FROZEN',
        });

        const { categories } = await service.listActiveOptions();

        expect(
          categories.FOOD.fields.storageCondition.map((option) => option.value),
        ).toEqual(['FROZEN']);
        expect(categories.FOOD.fields.foodType).toEqual([]);
      });

      it('hides only the sizes of a deactivated seeded item type', async () => {
        await seedDonationCatalogOptions(db);
        await db
          .update(donationCatalogOptions)
          .set({ isActive: false })
          .where(
            and(
              eq(donationCatalogOptions.category, 'CLOTHING'),
              eq(donationCatalogOptions.value, 'SHIRT'),
            ),
          );

        const { categories } = await service.listActiveOptions();

        const sizes = categories.CLOTHING.fields.size.map(
          (option) => option.value,
        );
        expect(sizes).toEqual(
          DONATION_CATALOG_SEED_DEPENDENT_OPTIONS.filter(
            (option) => option.parentValue !== 'SHIRT',
          ).map((option) => option.value),
        );
        expect(categories.CLOTHING.fields.itemType).toHaveLength(10);
        expect(categories.CLOTHING.fields.unit).toHaveLength(1);
        expect(categories.FOOD.fields.foodType).toHaveLength(3);
        expect(categories.PUJA.fields.freshness).toEqual([]);
      });

      it('keeps root options and empty fields, in deterministic order', async () => {
        const parent = await insertParent('PARENT', true);
        await insertOption({
          category: 'CLOTHING',
          fieldKey: 'size',
          value: 'P_B',
          label: 'B',
          sortOrder: 2,
          parentOptionId: parent.id,
        });
        await insertOption({
          category: 'CLOTHING',
          fieldKey: 'size',
          value: 'P_A2',
          label: 'A',
          sortOrder: 1,
          parentOptionId: parent.id,
        });
        await insertOption({
          category: 'CLOTHING',
          fieldKey: 'size',
          value: 'P_A1',
          label: 'A',
          sortOrder: 1,
          parentOptionId: parent.id,
        });
        await insertOption({
          category: 'CLOTHING',
          fieldKey: 'season',
          value: 'WINTER',
        });

        const first = await service.listActiveOptions();
        const second = await service.listActiveOptions();

        expect(second).toEqual(first);
        expect(
          first.categories.CLOTHING.fields.size.map((option) => option.value),
        ).toEqual(['P_A1', 'P_A2', 'P_B']);
        expect(
          first.categories.CLOTHING.fields.itemType.map(
            (option) => option.value,
          ),
        ).toEqual(['PARENT']);
        expect(
          first.categories.CLOTHING.fields.season.map((option) => option.value),
        ).toEqual(['WINTER']);
        expect(first.categories.CLOTHING.fields.condition).toEqual([]);
        expect(first.categories.PUJA.fields).toEqual({
          materialType: [],
          condition: [],
          freshness: [],
          unit: [],
        });
      });
    });

    it('returns clothing requires_size metadata', async () => {
      await insertOption({
        category: 'CLOTHING',
        fieldKey: 'item_type',
        value: 'SIZED',
        requiresSize: true,
      });
      await insertOption({
        category: 'CLOTHING',
        fieldKey: 'item_type',
        value: 'UNSIZED',
        requiresSize: false,
      });

      const { categories } = await service.listActiveOptions();

      expect(
        categories.CLOTHING.fields.itemType.map(({ value, requiresSize }) => ({
          value,
          requiresSize,
        })),
      ).toEqual([
        { value: 'SIZED', requiresSize: true },
        { value: 'UNSIZED', requiresSize: false },
      ]);
    });
  });

  describe('GET /donations/catalog-options', () => {
    it('rejects a request without a session with HTTP 401', async () => {
      const response = await request(app.getHttpServer() as App)
        .get('/donations/catalog-options')
        .expect(401);

      expect(response.body).toMatchObject({
        message: SESSION_UNAUTHORIZED_MESSAGE,
      });
    });

    it('rejects unknown and revoked sessions with HTTP 401', async () => {
      for (const token of ['not-a-session', REVOKED_TOKEN]) {
        await request(app.getHttpServer() as App)
          .get('/donations/catalog-options')
          .set('Authorization', `Bearer ${token}`)
          .expect(401);
      }
    });

    it('returns every field and its metadata to a valid session', async () => {
      await seedDonationCatalogOptions(db);

      const response = await request(app.getHttpServer() as App)
        .get('/donations/catalog-options')
        .set('Authorization', `Bearer ${VALID_TOKEN}`)
        .expect(200);

      const body = response.body as {
        success: boolean;
        message: string;
        data: Awaited<ReturnType<DonationCatalogService['listActiveOptions']>>;
      };
      expect(body).toEqual({
        success: true,
        message: DONATION_CATALOG_OPTIONS_FETCHED_MESSAGE,
        data: await service.listActiveOptions(),
      });

      const { categories } = body.data;
      expect(Object.keys(categories.FOOD.fields)).toEqual([
        'foodType',
        'storageCondition',
        'dietaryType',
        'unit',
      ]);
      expect(Object.keys(categories.CLOTHING.fields)).toEqual([
        'itemType',
        'suitableFor',
        'ageGroup',
        'size',
        'condition',
        'season',
        'unit',
      ]);
      expect(Object.keys(categories.PUJA.fields)).toEqual([
        'materialType',
        'condition',
        'freshness',
        'unit',
      ]);
      expect(categories.PUJA.fields.freshness).toEqual([]);
      expect(categories.CLOTHING.fields.itemType[0]).toMatchObject({
        value: 'SHIRT',
        label: 'Shirt',
        sortOrder: 1,
        parentOptionId: null,
        quantityPrecision: null,
        requiresSize: true,
      });
      const shirt = categories.CLOTHING.fields.itemType[0];
      const jeans = categories.CLOTHING.fields.itemType.find(
        (option) => option.value === 'JEANS',
      );
      expect(
        categories.CLOTHING.fields.size
          .filter((option) => option.parentOptionId === shirt.id)
          .map((option) => option.label),
      ).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL']);
      expect(
        categories.CLOTHING.fields.size
          .filter((option) => option.parentOptionId === jeans?.id)
          .map((option) => option.value),
      ).toEqual([
        'JEANS_28',
        'JEANS_30',
        'JEANS_32',
        'JEANS_34',
        'JEANS_36',
        'JEANS_38',
        'JEANS_40',
        'JEANS_42',
      ]);
      expect(categories.PUJA.fields.unit[0]).toMatchObject({
        value: 'KG',
        quantityPrecision: 3,
        requiresSize: null,
      });
    });

    it('returns parentOptionId for a dependent option', async () => {
      const [parent] = await db
        .insert(donationCatalogOptions)
        .values({
          category: 'CLOTHING',
          fieldKey: 'item_type',
          value: 'PARENT',
          label: 'Parent',
          requiresSize: true,
        })
        .returning();
      await insertOption({
        category: 'CLOTHING',
        fieldKey: 'size',
        value: 'CHILD',
        parentOptionId: parent.id,
      });

      const response = await request(app.getHttpServer() as App)
        .get('/donations/catalog-options')
        .set('Authorization', `Bearer ${VALID_TOKEN}`)
        .expect(200);

      const body = response.body as {
        data: Awaited<ReturnType<DonationCatalogService['listActiveOptions']>>;
      };
      expect(body.data.categories.CLOTHING.fields.size).toEqual([
        expect.objectContaining({ value: 'CHILD', parentOptionId: parent.id }),
      ]);
    });
  });
});

function unitRow(
  category: 'FOOD' | 'CLOTHING' | 'PUJA',
  value: string,
  label: string,
  sortOrder: number,
  quantityPrecision: number,
) {
  return { category, value, label, sortOrder, quantityPrecision };
}

function oldUnit(
  category: 'FOOD' | 'CLOTHING' | 'PUJA',
  value: string,
  label: string,
  sortOrder: number,
  quantityPrecision: number,
) {
  return {
    ...unitRow(category, value, label, sortOrder, quantityPrecision),
    fieldKey: 'unit',
  };
}

async function seedSessions(client: Sql): Promise<void> {
  await client`
    insert into users (id, full_name, phone, email, password_hash) values
      (${USER_ID}, 'Catalog IT', '+14155557101', 'catalog.it@resqgrid.test', 'h')`;
  await client`
    insert into sessions (user_id, token_hash, expires_at, revoked_at) values
      (${USER_ID}, ${hashSessionToken(VALID_TOKEN)}, now() + interval '1 hour', null),
      (${USER_ID}, ${hashSessionToken(REVOKED_TOKEN)}, now() + interval '1 hour', now())`;
}
