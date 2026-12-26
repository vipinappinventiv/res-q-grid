import type { Database } from '../database.service';
import {
  DONATION_CATALOG_SEED_DEPENDENT_OPTIONS,
  DONATION_CATALOG_SEED_OPTIONS,
  seedDonationCatalogOptions,
} from './donation-catalog-options.seed';

const fieldOptions = (category: string, fieldKey: string) =>
  DONATION_CATALOG_SEED_OPTIONS.filter(
    (option) => option.category === category && option.fieldKey === fieldKey,
  );

const valueLabels = (category: string, fieldKey: string) =>
  fieldOptions(category, fieldKey).map(({ value, label }) => [value, label]);

const unitRows = (category: string) =>
  fieldOptions(category, 'unit').map(({ value, label, quantityPrecision }) => [
    value,
    label,
    quantityPrecision,
  ]);

describe('DONATION_CATALOG_SEED_OPTIONS', () => {
  describe('units', () => {
    const fourUnits = [
      ['KG', 'Kg', 3],
      ['LITRE', 'Litres', 2],
      ['PIECE', 'Pieces', 0],
      ['PACKET', 'Packets', 0],
    ];

    it('maps FOOD to KG, LITRE, PIECE and PACKET', () => {
      expect(unitRows('FOOD')).toEqual(fourUnits);
    });

    it('maps CLOTHING to PIECE only', () => {
      expect(unitRows('CLOTHING')).toEqual([['PIECE', 'Pieces', 0]]);
    });

    it('maps PUJA to KG, LITRE, PIECE and PACKET', () => {
      expect(unitRows('PUJA')).toEqual(fourUnits);
    });

    it('never seeds GRAM, PAIR or SET', () => {
      const values = fieldOptions('FOOD', 'unit')
        .concat(fieldOptions('CLOTHING', 'unit'), fieldOptions('PUJA', 'unit'))
        .map((option) => option.value);
      for (const excluded of ['GRAM', 'PAIR', 'SET']) {
        expect(values).not.toContain(excluded);
      }
    });
  });

  it('seeds the approved FOOD options', () => {
    expect(valueLabels('FOOD', 'food_type')).toEqual([
      ['COOKED', 'Cooked Food'],
      ['RAW', 'Raw Food'],
      ['PACKAGED', 'Packaged Food'],
    ]);
    expect(valueLabels('FOOD', 'storage_condition')).toEqual([
      ['ROOM_TEMPERATURE', 'Room Temperature'],
      ['REFRIGERATED', 'Refrigerated'],
      ['FROZEN', 'Frozen'],
    ]);
    expect(valueLabels('FOOD', 'dietary_type')).toEqual([
      ['VEGETARIAN', 'Vegetarian'],
      ['NON_VEGETARIAN', 'Non-Vegetarian'],
      ['VEGAN', 'Vegan'],
    ]);
  });

  it('seeds the approved CLOTHING options', () => {
    expect(valueLabels('CLOTHING', 'item_type')).toEqual([
      ['SHIRT', 'Shirt'],
      ['T_SHIRT', 'T-Shirt'],
      ['TROUSER', 'Trouser'],
      ['JEANS', 'Jeans'],
      ['KURTA', 'Kurta'],
      ['SAREE', 'Saree'],
      ['DRESS', 'Dress'],
      ['JACKET', 'Jacket'],
      ['SWEATER', 'Sweater'],
      ['BLANKET', 'Blanket'],
      ['OTHER', 'Other'],
    ]);
    expect(valueLabels('CLOTHING', 'suitable_for')).toEqual([
      ['MEN', 'Men'],
      ['WOMEN', 'Women'],
      ['UNISEX', 'Unisex'],
    ]);
    expect(valueLabels('CLOTHING', 'age_group')).toEqual([
      ['INFANT', 'Infant'],
      ['KIDS', 'Kids'],
      ['TEEN', 'Teen'],
      ['ADULT', 'Adult'],
      ['SENIOR', 'Senior'],
    ]);
    expect(valueLabels('CLOTHING', 'condition')).toEqual([
      ['NEW', 'New'],
      ['LIKE_NEW', 'Like New'],
      ['GOOD', 'Good'],
      ['FAIR', 'Fair'],
    ]);
    expect(valueLabels('CLOTHING', 'season')).toEqual([
      ['SUMMER', 'Summer'],
      ['WINTER', 'Winter'],
      ['MONSOON', 'Monsoon'],
      ['ALL_SEASON', 'All Season'],
    ]);
  });

  it('marks which clothing item types require a size', () => {
    const requiresSize = Object.fromEntries(
      fieldOptions('CLOTHING', 'item_type').map((option) => [
        option.value,
        option.requiresSize,
      ]),
    );

    expect(requiresSize).toEqual({
      SHIRT: true,
      T_SHIRT: true,
      TROUSER: true,
      JEANS: true,
      KURTA: true,
      DRESS: true,
      JACKET: true,
      SWEATER: true,
      SAREE: false,
      BLANKET: false,
      OTHER: false,
    });
  });

  it('seeds sizes only as dependent options', () => {
    expect(fieldOptions('CLOTHING', 'size')).toEqual([]);
  });

  it('seeds the approved PUJA options and no freshness options', () => {
    expect(valueLabels('PUJA', 'material_type')).toEqual([
      ['FLOWERS', 'Flowers'],
      ['GARLAND', 'Garland'],
      ['LEAVES', 'Leaves'],
      ['PRASAD', 'Prasad'],
      ['FRUITS', 'Fruits'],
      ['COCONUT', 'Coconut'],
      ['CLOTH', 'Cloth'],
      ['INCENSE', 'Incense'],
      ['OTHER', 'Other'],
    ]);
    expect(valueLabels('PUJA', 'condition')).toEqual([
      ['GOOD', 'Good'],
      ['USABLE', 'Usable'],
    ]);
    expect(fieldOptions('PUJA', 'freshness')).toEqual([]);
  });

  it('sets precision only on units and requires_size only on item types', () => {
    for (const option of DONATION_CATALOG_SEED_OPTIONS) {
      expect(option.quantityPrecision !== null).toBe(
        option.fieldKey === 'unit',
      );
      expect(option.requiresSize !== null).toBe(
        option.category === 'CLOTHING' && option.fieldKey === 'item_type',
      );
    }
  });

  it('numbers sort_order 1..n within each field', () => {
    const byField = new Map<string, number[]>();
    for (const option of DONATION_CATALOG_SEED_OPTIONS) {
      const key = `${option.category}:${option.fieldKey}`;
      byField.set(key, [...(byField.get(key) ?? []), option.sortOrder]);
    }
    for (const orders of byField.values()) {
      expect(orders).toEqual(orders.map((_, index) => index + 1));
    }
  });

  it('uses UPPER_SNAKE_CASE values, unique per category and field', () => {
    const all = [
      ...DONATION_CATALOG_SEED_OPTIONS,
      ...DONATION_CATALOG_SEED_DEPENDENT_OPTIONS,
    ];
    const keys = all.map(
      (option) => `${option.category}:${option.fieldKey}:${option.value}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const option of all) {
      expect(option.value).toMatch(/^[A-Z][A-Z0-9_]*$/);
    }
  });
});

describe('DONATION_CATALOG_SEED_DEPENDENT_OPTIONS', () => {
  const sizes = DONATION_CATALOG_SEED_DEPENDENT_OPTIONS;
  const letters = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
  const waists = ['28', '30', '32', '34', '36', '38', '40', '42'];
  const sizesOf = (itemType: string) =>
    sizes
      .filter((option) => option.parentValue === itemType)
      .map(({ value, label }) => [value, label]);

  it('seeds 52 CLOTHING size options parented by item type', () => {
    expect(sizes).toHaveLength(52);
    for (const option of sizes) {
      expect(option).toMatchObject({
        category: 'CLOTHING',
        fieldKey: 'size',
        parentFieldKey: 'item_type',
        quantityPrecision: null,
        requiresSize: null,
      });
    }
  });

  it.each(['SHIRT', 'T_SHIRT', 'KURTA', 'DRESS', 'JACKET', 'SWEATER'])(
    'gives %s the letter sizes XS to XXL',
    (itemType) => {
      expect(sizesOf(itemType)).toEqual(
        letters.map((size) => [`${itemType}_${size}`, size]),
      );
    },
  );

  it.each(['TROUSER', 'JEANS'])(
    'gives %s the waist sizes 28 to 42',
    (itemType) => {
      expect(sizesOf(itemType)).toEqual(
        waists.map((size) => [`${itemType}_${size}`, size]),
      );
    },
  );

  it('parents sizes only to item types that require a size', () => {
    const sized = fieldOptions('CLOTHING', 'item_type')
      .filter((option) => option.requiresSize)
      .map((option) => option.value);
    const parents = [...new Set(sizes.map((option) => option.parentValue))];

    expect(parents).toEqual(sized);
    for (const unsized of ['SAREE', 'BLANKET', 'OTHER']) {
      expect(sizesOf(unsized)).toEqual([]);
    }
  });

  it('orders sizes 1..52 by item type, then size within each parent', () => {
    expect(sizes.map((option) => option.sortOrder)).toEqual(
      sizes.map((_, index) => index + 1),
    );
    for (const parent of new Set(sizes.map((option) => option.parentValue))) {
      const orders = sizes
        .filter((option) => option.parentValue === parent)
        .map((option) => option.sortOrder);
      expect(orders).toEqual([...orders].sort((a, b) => a - b));
    }
  });
});

describe('seedDonationCatalogOptions', () => {
  it('does not query the database when there is nothing to seed', async () => {
    const insert = jest.fn();

    await expect(
      seedDonationCatalogOptions({ insert } as unknown as Database, [], []),
    ).resolves.toEqual({ inserted: 0, updated: 0, unchanged: 0 });
    expect(insert).not.toHaveBeenCalled();
  });
});
