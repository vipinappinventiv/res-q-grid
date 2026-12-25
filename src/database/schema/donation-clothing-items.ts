import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  numeric,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { donations } from './donations';

/**
 * One or more rows per CLOTHING donation. The database requires an active
 * catalog unit, whole numbers for PIECE, PAIR and SET, and the catalog's
 * `quantity_precision` for other units. Required sizes are validated by the
 * backend. Application writes must set `updated_at` on every update.
 *
 * Triggers (SQL only, see migration 0009):
 * - the parent must be a CLOTHING donation (`donation_clothing_items_category`);
 * - once the donation's verification is finalized, rows cannot be added,
 *   changed or removed (`donation_clothing_items_verified`).
 * Lock the parent donation `FOR UPDATE` before writing (see `donations`).
 */
export const donationClothingItems = pgTable(
  'donation_clothing_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    donationId: uuid('donation_id')
      .notNull()
      .references(() => donations.id, { onDelete: 'restrict' }),
    itemType: varchar('item_type').notNull(),
    suitableFor: varchar('suitable_for').notNull(),
    ageGroup: varchar('age_group').notNull(),
    size: varchar('size'),
    quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull(),
    unit: varchar('unit').notNull(),
    condition: varchar('condition').notNull(),
    season: varchar('season').notNull(),
    sortOrder: integer('sort_order').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('donation_clothing_items_quantity_check', sql`${table.quantity} > 0`),
    check(
      'donation_clothing_items_unit_canonical_check',
      sql`${table.unit} ~ '^[A-Z][A-Z0-9_]*$'`,
    ),
    check(
      'donation_clothing_items_count_unit_whole_check',
      sql`${table.unit} not in ('PIECE', 'PAIR', 'SET') or ${table.quantity} = trunc(${table.quantity})`,
    ),
    check(
      'donation_clothing_items_sort_order_check',
      sql`${table.sortOrder} > 0`,
    ),
    unique('donation_clothing_items_donation_id_sort_order_unique').on(
      table.donationId,
      table.sortOrder,
    ),
  ],
);
