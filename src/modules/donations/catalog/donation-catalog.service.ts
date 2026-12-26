import { Injectable } from '@nestjs/common';
import { and, asc, eq, isNull, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { DatabaseService } from '../../../database/database.service';
import { donationCatalogOptions } from '../../../database/schema';
import { donationCategoryEnum } from '../../../database/schema/enums';

export type DonationCategory = (typeof donationCategoryEnum.enumValues)[number];

/**
 * Response field name → `donation_catalog_options.field_key`, per category.
 * Every listed field is always returned, with an empty list when no active
 * option exists. Field keys not listed here are not exposed.
 */
export const DONATION_CATALOG_FIELDS = {
  FOOD: {
    foodType: 'food_type',
    storageCondition: 'storage_condition',
    dietaryType: 'dietary_type',
    unit: 'unit',
  },
  CLOTHING: {
    itemType: 'item_type',
    suitableFor: 'suitable_for',
    ageGroup: 'age_group',
    size: 'size',
    condition: 'condition',
    season: 'season',
    unit: 'unit',
  },
  PUJA: {
    materialType: 'material_type',
    condition: 'condition',
    freshness: 'freshness',
    unit: 'unit',
  },
} as const satisfies Record<DonationCategory, Record<string, string>>;

export type DonationCatalogOption = {
  id: string;
  value: string;
  label: string;
  sortOrder: number;
  parentOptionId: string | null;
  quantityPrecision: number | null;
  requiresSize: boolean | null;
};

export type DonationCatalogRow = DonationCatalogOption & {
  category: DonationCategory;
  fieldKey: string;
};

export type DonationCatalogOptionsResult = {
  categories: Record<
    DonationCategory,
    { fields: Record<string, DonationCatalogOption[]> }
  >;
};

const parentOption = alias(donationCatalogOptions, 'parent_option');

@Injectable()
export class DonationCatalogService {
  constructor(private readonly database: DatabaseService) {}

  /** Active options; a dependent option is listed only while its parent is active. */
  async listActiveOptions(): Promise<DonationCatalogOptionsResult> {
    const rows = await this.database.db
      .select({
        id: donationCatalogOptions.id,
        category: donationCatalogOptions.category,
        fieldKey: donationCatalogOptions.fieldKey,
        value: donationCatalogOptions.value,
        label: donationCatalogOptions.label,
        sortOrder: donationCatalogOptions.sortOrder,
        parentOptionId: donationCatalogOptions.parentOptionId,
        quantityPrecision: donationCatalogOptions.quantityPrecision,
        requiresSize: donationCatalogOptions.requiresSize,
      })
      .from(donationCatalogOptions)
      .leftJoin(
        parentOption,
        eq(parentOption.id, donationCatalogOptions.parentOptionId),
      )
      .where(
        and(
          eq(donationCatalogOptions.isActive, true),
          or(
            isNull(donationCatalogOptions.parentOptionId),
            eq(parentOption.isActive, true),
          ),
        ),
      )
      .orderBy(
        asc(donationCatalogOptions.sortOrder),
        asc(donationCatalogOptions.label),
        asc(donationCatalogOptions.value),
      );

    return groupCatalogOptions(rows);
  }
}

/** Groups ordered rows by category and response field, keeping row order. */
export function groupCatalogOptions(
  rows: readonly DonationCatalogRow[],
): DonationCatalogOptionsResult {
  const byKey = new Map<string, DonationCatalogOption[]>();
  for (const { category, fieldKey, ...option } of rows) {
    const key = `${category}:${fieldKey}`;
    const options = byKey.get(key) ?? [];
    options.push(option);
    byKey.set(key, options);
  }

  const fieldsOf = (category: DonationCategory) => {
    const fields: Record<string, DonationCatalogOption[]> = {};
    for (const [name, fieldKey] of Object.entries(
      DONATION_CATALOG_FIELDS[category],
    )) {
      fields[name] = byKey.get(`${category}:${fieldKey}`) ?? [];
    }
    return { fields };
  };

  return {
    categories: {
      FOOD: fieldsOf('FOOD'),
      CLOTHING: fieldsOf('CLOTHING'),
      PUJA: fieldsOf('PUJA'),
    },
  };
}
