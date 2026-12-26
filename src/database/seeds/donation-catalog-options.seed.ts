import { inArray, sql } from 'drizzle-orm';
import type { Database } from '../database.service';
import { donationCatalogOptions } from '../schema';
import { donationCategoryEnum } from '../schema/enums';

type DonationCategory = (typeof donationCategoryEnum.enumValues)[number];

export type DonationCatalogSeedOption = {
  category: DonationCategory;
  fieldKey: string;
  value: string;
  label: string;
  sortOrder: number;
  quantityPrecision: number | null;
  requiresSize: boolean | null;
};

/** An option whose `parent_option_id` is the seeded option it depends on. */
export type DonationCatalogSeedDependentOption = DonationCatalogSeedOption & {
  parentFieldKey: string;
  parentValue: string;
};

export type DonationCatalogSeedResult = {
  inserted: number;
  updated: number;
  unchanged: number;
};

type CatalogOptionInput = {
  value: string;
  label: string;
  quantityPrecision?: number;
  requiresSize?: boolean;
};

const UNITS = {
  KG: { label: 'Kg', quantityPrecision: 3 },
  LITRE: { label: 'Litres', quantityPrecision: 2 },
  PIECE: { label: 'Pieces', quantityPrecision: 0 },
  PACKET: { label: 'Packets', quantityPrecision: 0 },
} as const;

function units(...codes: (keyof typeof UNITS)[]): CatalogOptionInput[] {
  return codes.map((code) => ({ value: code, ...UNITS[code] }));
}

function options(...pairs: [string, string][]): CatalogOptionInput[] {
  return pairs.map(([value, label]) => ({ value, label }));
}

function itemType(
  value: string,
  label: string,
  requiresSize: boolean,
): CatalogOptionInput {
  return { value, label, requiresSize };
}

/**
 * Approved V1 catalog. Options are listed in display order; `sort_order` is
 * the position within the field. CLOTHING sizes are seeded separately as
 * dependent options. PUJA `freshness` stays empty in V1.
 */
const CATALOG: Record<
  DonationCategory,
  Record<string, readonly CatalogOptionInput[]>
> = {
  FOOD: {
    food_type: options(
      ['COOKED', 'Cooked Food'],
      ['RAW', 'Raw Food'],
      ['PACKAGED', 'Packaged Food'],
    ),
    storage_condition: options(
      ['ROOM_TEMPERATURE', 'Room Temperature'],
      ['REFRIGERATED', 'Refrigerated'],
      ['FROZEN', 'Frozen'],
    ),
    dietary_type: options(
      ['VEGETARIAN', 'Vegetarian'],
      ['NON_VEGETARIAN', 'Non-Vegetarian'],
      ['VEGAN', 'Vegan'],
    ),
    unit: units('KG', 'LITRE', 'PIECE', 'PACKET'),
  },
  CLOTHING: {
    item_type: [
      itemType('SHIRT', 'Shirt', true),
      itemType('T_SHIRT', 'T-Shirt', true),
      itemType('TROUSER', 'Trouser', true),
      itemType('JEANS', 'Jeans', true),
      itemType('KURTA', 'Kurta', true),
      itemType('SAREE', 'Saree', false),
      itemType('DRESS', 'Dress', true),
      itemType('JACKET', 'Jacket', true),
      itemType('SWEATER', 'Sweater', true),
      itemType('BLANKET', 'Blanket', false),
      itemType('OTHER', 'Other', false),
    ],
    suitable_for: options(
      ['MEN', 'Men'],
      ['WOMEN', 'Women'],
      ['UNISEX', 'Unisex'],
    ),
    age_group: options(
      ['INFANT', 'Infant'],
      ['KIDS', 'Kids'],
      ['TEEN', 'Teen'],
      ['ADULT', 'Adult'],
      ['SENIOR', 'Senior'],
    ),
    condition: options(
      ['NEW', 'New'],
      ['LIKE_NEW', 'Like New'],
      ['GOOD', 'Good'],
      ['FAIR', 'Fair'],
    ),
    season: options(
      ['SUMMER', 'Summer'],
      ['WINTER', 'Winter'],
      ['MONSOON', 'Monsoon'],
      ['ALL_SEASON', 'All Season'],
    ),
    unit: units('PIECE'),
  },
  PUJA: {
    material_type: options(
      ['FLOWERS', 'Flowers'],
      ['GARLAND', 'Garland'],
      ['LEAVES', 'Leaves'],
      ['PRASAD', 'Prasad'],
      ['FRUITS', 'Fruits'],
      ['COCONUT', 'Coconut'],
      ['CLOTH', 'Cloth'],
      ['INCENSE', 'Incense'],
      ['OTHER', 'Other'],
    ),
    condition: options(['GOOD', 'Good'], ['USABLE', 'Usable']),
    unit: units('KG', 'LITRE', 'PIECE', 'PACKET'),
  },
};

export const DONATION_CATALOG_SEED_OPTIONS: readonly DonationCatalogSeedOption[] =
  donationCategoryEnum.enumValues.flatMap((category) =>
    Object.entries(CATALOG[category]).flatMap(([fieldKey, fieldOptions]) =>
      fieldOptions.map((option, index) => ({
        category,
        fieldKey,
        value: option.value,
        label: option.label,
        sortOrder: index + 1,
        quantityPrecision: option.quantityPrecision ?? null,
        requiresSize: option.requiresSize ?? null,
      })),
    ),
  );

const LETTER_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const WAIST_SIZES = ['28', '30', '32', '34', '36', '38', '40', '42'];

/** Sizes offered per item type with `requires_size = true`. */
const SIZES_BY_ITEM_TYPE: Record<string, readonly string[]> = {
  SHIRT: LETTER_SIZES,
  T_SHIRT: LETTER_SIZES,
  TROUSER: WAIST_SIZES,
  JEANS: WAIST_SIZES,
  KURTA: LETTER_SIZES,
  DRESS: LETTER_SIZES,
  JACKET: LETTER_SIZES,
  SWEATER: LETTER_SIZES,
};

/**
 * CLOTHING sizes, one row per item type and size because a catalog value is
 * unique per category and field and has a single parent. Values carry the
 * item type prefix (`SHIRT_M`); labels are the plain size. `sort_order` runs
 * through the whole field in item type order, so sizes stay in order both
 * within a parent and in the flat list.
 */
export const DONATION_CATALOG_SEED_DEPENDENT_OPTIONS: readonly DonationCatalogSeedDependentOption[] =
  CATALOG.CLOTHING.item_type
    .flatMap((item) =>
      (SIZES_BY_ITEM_TYPE[item.value] ?? []).map((size) => ({
        category: 'CLOTHING' as const,
        fieldKey: 'size',
        value: `${item.value}_${size}`,
        label: size,
        quantityPrecision: null,
        requiresSize: null,
        parentFieldKey: 'item_type',
        parentValue: item.value,
      })),
    )
    .map((option, index) => ({ ...option, sortOrder: index + 1 }));

type SeedExecutor = Pick<Database, 'insert' | 'select'>;

/**
 * Inserts missing options and realigns label, order, precision, size and
 * parent metadata of seeded rows. Never deletes rows or changes `is_active`,
 * so options deactivated in the database stay inactive. Dependent options are
 * written after their parents, in the same transaction.
 */
export async function seedDonationCatalogOptions(
  db: Database,
  options: readonly DonationCatalogSeedOption[] = DONATION_CATALOG_SEED_OPTIONS,
  dependentOptions: readonly DonationCatalogSeedDependentOption[] = DONATION_CATALOG_SEED_DEPENDENT_OPTIONS,
): Promise<DonationCatalogSeedResult> {
  if (options.length === 0 && dependentOptions.length === 0) {
    return { inserted: 0, updated: 0, unchanged: 0 };
  }

  return db.transaction(async (tx) => {
    const parents = await upsertOptions(
      tx,
      options.map((option) => ({ ...option, parentOptionId: null })),
    );
    const parentIds = await findParentIds(tx, dependentOptions);
    const dependents = await upsertOptions(
      tx,
      dependentOptions.map(({ parentFieldKey, parentValue, ...option }) => ({
        ...option,
        parentOptionId: parentIds.get(
          optionKey(option.category, parentFieldKey, parentValue),
        )!,
      })),
    );

    return {
      inserted: parents.inserted + dependents.inserted,
      updated: parents.updated + dependents.updated,
      unchanged: parents.unchanged + dependents.unchanged,
    };
  });
}

function optionKey(category: string, fieldKey: string, value: string): string {
  return `${category}:${fieldKey}:${value}`;
}

async function findParentIds(
  executor: SeedExecutor,
  dependentOptions: readonly DonationCatalogSeedDependentOption[],
): Promise<Map<string, string>> {
  const parentKeys = new Set(
    dependentOptions.map((option) =>
      optionKey(option.category, option.parentFieldKey, option.parentValue),
    ),
  );
  if (parentKeys.size === 0) {
    return new Map();
  }

  const rows = await executor
    .select({
      id: donationCatalogOptions.id,
      category: donationCatalogOptions.category,
      fieldKey: donationCatalogOptions.fieldKey,
      value: donationCatalogOptions.value,
    })
    .from(donationCatalogOptions)
    .where(
      inArray(donationCatalogOptions.fieldKey, [
        ...new Set(dependentOptions.map((option) => option.parentFieldKey)),
      ]),
    );

  const ids = new Map(
    rows.map((row) => [
      optionKey(row.category, row.fieldKey, row.value),
      row.id,
    ]),
  );
  for (const key of parentKeys) {
    if (!ids.has(key)) {
      throw new Error(`Donation catalog parent option ${key} is missing.`);
    }
  }
  return ids;
}

async function upsertOptions(
  executor: SeedExecutor,
  rows: readonly (DonationCatalogSeedOption & {
    parentOptionId: string | null;
  })[],
): Promise<DonationCatalogSeedResult> {
  if (rows.length === 0) {
    return { inserted: 0, updated: 0, unchanged: 0 };
  }

  const changed = await executor
    .insert(donationCatalogOptions)
    .values([...rows])
    .onConflictDoUpdate({
      target: [
        donationCatalogOptions.category,
        donationCatalogOptions.fieldKey,
        donationCatalogOptions.value,
      ],
      set: {
        label: sql`excluded.label`,
        sortOrder: sql`excluded.sort_order`,
        quantityPrecision: sql`excluded.quantity_precision`,
        requiresSize: sql`excluded.requires_size`,
        parentOptionId: sql`excluded.parent_option_id`,
        updatedAt: sql`now()`,
      },
      setWhere: sql`(${donationCatalogOptions.label}, ${donationCatalogOptions.sortOrder}, ${donationCatalogOptions.quantityPrecision}, ${donationCatalogOptions.requiresSize}, ${donationCatalogOptions.parentOptionId})
        is distinct from (excluded.label, excluded.sort_order, excluded.quantity_precision, excluded.requires_size, excluded.parent_option_id)`,
    })
    // xmax is 0 only for rows this statement inserted.
    .returning({ inserted: sql<boolean>`xmax = 0` });

  const inserted = changed.filter((row) => row.inserted).length;
  const updated = changed.length - inserted;

  return { inserted, updated, unchanged: rows.length - changed.length };
}
