import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  integer,
  pgTable,
  smallint,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { donationCategoryEnum } from './enums';

/**
 * Dropdown values, loaded by seed scripts.
 * Application writes must set `updated_at` on every update.
 *
 * Units use `field_key = 'unit'` with an upper-case `value` such as KG and must
 * set `quantity_precision`. Migration 0009 accepts a donated unit only if it is
 * an active option of the donation's category, so units must be seeded before
 * any donation can be created. Once a donation detail uses a unit, its row
 * cannot be deleted and its category, field key, value and precision cannot
 * change (`donation_catalog_options_referenced_unit`).
 */
export const donationCatalogOptions = pgTable(
  'donation_catalog_options',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    category: donationCategoryEnum('category').notNull(),
    fieldKey: varchar('field_key').notNull(),
    value: varchar('value').notNull(),
    label: varchar('label').notNull(),
    parentOptionId: uuid('parent_option_id'),
    sortOrder: integer('sort_order').notNull().default(0),
    quantityPrecision: smallint('quantity_precision'),
    requiresSize: boolean('requires_size'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // This is a self-referencing foreign key because parentOptionId references
    // the id column of the same donation_catalog_options table.
    //
    // We define it at the table level instead of using .references() directly
    // in the column definition because the table is referencing itself.
    // This also allows us to explicitly name the constraint.
    foreignKey({
      name: 'donation_catalog_options_parent_option_fk',
      columns: [table.parentOptionId],
      foreignColumns: [table.id],
    }).onDelete('restrict'),
    check(
      'donation_catalog_options_quantity_precision_check',
      sql`${table.quantityPrecision} is null or ${table.quantityPrecision} between 0 and 3`,
    ),
    check(
      'donation_catalog_options_requires_size_check',
      sql`${table.requiresSize} is null or ${table.category} = 'CLOTHING'`,
    ),
    check(
      'donation_catalog_options_unit_precision_check',
      sql`${table.fieldKey} <> 'unit' or ${table.quantityPrecision} is not null`,
    ),
    check(
      'donation_catalog_options_unit_value_check',
      sql`${table.fieldKey} <> 'unit' or ${table.value} ~ '^[A-Z][A-Z0-9_]*$'`,
    ),
    unique('donation_catalog_options_category_field_key_value_unique').on(
      table.category,
      table.fieldKey,
      table.value,
    ),
  ],
);
/**
 * category	field_key	value	label	precision
    FOOD	unit	KG	Kilogram	3
    FOOD	unit	LITRE	Litre	2
    FOOD	unit	PIECE	Piece	0
 */
