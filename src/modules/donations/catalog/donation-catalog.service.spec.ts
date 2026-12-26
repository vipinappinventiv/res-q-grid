import type { DatabaseService } from '../../../database/database.service';
import {
  DonationCatalogService,
  groupCatalogOptions,
  type DonationCatalogRow,
} from './donation-catalog.service';

function row(
  overrides: Partial<DonationCatalogRow> &
    Pick<DonationCatalogRow, 'category' | 'fieldKey' | 'value'>,
): DonationCatalogRow {
  return {
    id: `id-${overrides.category}-${overrides.fieldKey}-${overrides.value}`,
    label: overrides.value,
    sortOrder: 0,
    parentOptionId: null,
    quantityPrecision: null,
    requiresSize: null,
    ...overrides,
  };
}

describe('groupCatalogOptions', () => {
  it('returns every contract field, empty when no option exists', () => {
    expect(groupCatalogOptions([])).toEqual({
      categories: {
        FOOD: {
          fields: {
            foodType: [],
            storageCondition: [],
            dietaryType: [],
            unit: [],
          },
        },
        CLOTHING: {
          fields: {
            itemType: [],
            suitableFor: [],
            ageGroup: [],
            size: [],
            condition: [],
            season: [],
            unit: [],
          },
        },
        PUJA: {
          fields: {
            materialType: [],
            condition: [],
            freshness: [],
            unit: [],
          },
        },
      },
    });
  });

  it('groups options by category and field key, keeping row order', () => {
    const result = groupCatalogOptions([
      row({ category: 'FOOD', fieldKey: 'unit', value: 'KG', sortOrder: 1 }),
      row({ category: 'PUJA', fieldKey: 'unit', value: 'KG', sortOrder: 1 }),
      row({ category: 'FOOD', fieldKey: 'food_type', value: 'A' }),
      row({ category: 'FOOD', fieldKey: 'unit', value: 'LITRE', sortOrder: 2 }),
      row({ category: 'PUJA', fieldKey: 'condition', value: 'C' }),
    ]);

    expect(
      result.categories.FOOD.fields.unit.map((option) => option.value),
    ).toEqual(['KG', 'LITRE']);
    expect(
      result.categories.FOOD.fields.foodType.map((option) => option.value),
    ).toEqual(['A']);
    expect(
      result.categories.PUJA.fields.unit.map((option) => option.value),
    ).toEqual(['KG']);
    expect(
      result.categories.PUJA.fields.condition.map((option) => option.value),
    ).toEqual(['C']);
    expect(result.categories.CLOTHING.fields.condition).toEqual([]);
  });

  it('maps snake_case field keys to camelCase response fields', () => {
    const result = groupCatalogOptions([
      row({ category: 'FOOD', fieldKey: 'storage_condition', value: 'S' }),
      row({ category: 'FOOD', fieldKey: 'dietary_type', value: 'D' }),
      row({ category: 'CLOTHING', fieldKey: 'item_type', value: 'I' }),
      row({ category: 'CLOTHING', fieldKey: 'suitable_for', value: 'F' }),
      row({ category: 'CLOTHING', fieldKey: 'age_group', value: 'G' }),
      row({ category: 'PUJA', fieldKey: 'material_type', value: 'M' }),
    ]);

    expect(result.categories.FOOD.fields.storageCondition).toHaveLength(1);
    expect(result.categories.FOOD.fields.dietaryType).toHaveLength(1);
    expect(result.categories.CLOTHING.fields.itemType).toHaveLength(1);
    expect(result.categories.CLOTHING.fields.suitableFor).toHaveLength(1);
    expect(result.categories.CLOTHING.fields.ageGroup).toHaveLength(1);
    expect(result.categories.PUJA.fields.materialType).toHaveLength(1);
  });

  it('ignores field keys outside the response contract', () => {
    const result = groupCatalogOptions([
      row({ category: 'FOOD', fieldKey: 'packaging', value: 'BOX' }),
      row({ category: 'FOOD', fieldKey: 'season', value: 'WINTER' }),
    ]);

    expect(Object.keys(result.categories.FOOD.fields)).toEqual([
      'foodType',
      'storageCondition',
      'dietaryType',
      'unit',
    ]);
    expect(
      Object.values(result.categories.FOOD.fields).every(
        (options) => options.length === 0,
      ),
    ).toBe(true);
  });

  it('returns unit precision and clothing size metadata without category or field key', () => {
    const result = groupCatalogOptions([
      row({
        id: 'unit-id',
        category: 'FOOD',
        fieldKey: 'unit',
        value: 'LITRE',
        label: 'Litres',
        sortOrder: 2,
        quantityPrecision: 2,
      }),
      row({
        id: 'item-id',
        category: 'CLOTHING',
        fieldKey: 'item_type',
        value: 'SHIRT',
        label: 'Shirt',
        requiresSize: true,
      }),
    ]);

    expect(result.categories.FOOD.fields.unit).toEqual([
      {
        id: 'unit-id',
        value: 'LITRE',
        label: 'Litres',
        sortOrder: 2,
        parentOptionId: null,
        quantityPrecision: 2,
        requiresSize: null,
      },
    ]);
    expect(result.categories.CLOTHING.fields.itemType).toEqual([
      {
        id: 'item-id',
        value: 'SHIRT',
        label: 'Shirt',
        sortOrder: 0,
        parentOptionId: null,
        quantityPrecision: null,
        requiresSize: true,
      },
    ]);
  });

  it('returns PUJA freshness as an empty list when it has no options', () => {
    const result = groupCatalogOptions([
      row({ category: 'PUJA', fieldKey: 'condition', value: 'C' }),
    ]);

    expect(result.categories.PUJA.fields.freshness).toEqual([]);
  });
});

describe('DonationCatalogService', () => {
  it('queries active options with their parent in one query, in display order', async () => {
    const rows = [
      row({ category: 'CLOTHING', fieldKey: 'unit', value: 'PIECE' }),
    ];
    const orderBy = jest.fn().mockResolvedValue(rows);
    const where = jest.fn().mockReturnValue({ orderBy });
    const leftJoin = jest.fn().mockReturnValue({ where });
    const from = jest.fn().mockReturnValue({ leftJoin });
    const select = jest.fn().mockReturnValue({ from });
    const service = new DonationCatalogService({
      db: { select },
    } as unknown as DatabaseService);

    const result = await service.listActiveOptions();

    expect(select).toHaveBeenCalledTimes(1);
    expect(leftJoin).toHaveBeenCalledTimes(1);
    expect(where).toHaveBeenCalledTimes(1);
    expect(orderBy).toHaveBeenCalledTimes(1);
    expect(orderBy.mock.calls[0]).toHaveLength(3);
    expect(
      result.categories.CLOTHING.fields.unit.map((option) => option.value),
    ).toEqual(['PIECE']);
  });
});
