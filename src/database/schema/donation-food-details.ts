import { sql } from 'drizzle-orm';
import {
  check,
  numeric,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { donations } from './donations';

/**
 * One row per FOOD donation. Triggers in migration 0009 enforce the category
 * match, require an active catalog unit and its `quantity_precision`, and lock
 * the row once verification is finalized. Lock the parent donation `FOR UPDATE` before
 * writing (see `donations`). Application writes must set `updated_at` on every
 * update.
 */
export const donationFoodDetails = pgTable(
  'donation_food_details',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    donationId: uuid('donation_id')
      .notNull()
      .unique()
      .references(() => donations.id, { onDelete: 'restrict' }),
    foodName: varchar('food_name').notNull(),
    foodType: varchar('food_type').notNull(),
    quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull(),
    unit: varchar('unit').notNull(),
    preparedAt: timestamp('prepared_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    useBy: timestamp('use_by', { withTimezone: true, mode: 'date' }).notNull(),
    storageCondition: varchar('storage_condition').notNull(),
    dietaryType: varchar('dietary_type').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('donation_food_details_quantity_check', sql`${table.quantity} > 0`),
    check(
      'donation_food_details_unit_canonical_check',
      sql`${table.unit} ~ '^[A-Z][A-Z0-9_]*$'`,
    ),
    check(
      'donation_food_details_count_unit_whole_check',
      sql`${table.unit} not in ('PIECE', 'PAIR', 'SET') or ${table.quantity} = trunc(${table.quantity})`,
    ),
    check(
      'donation_food_details_use_by_check',
      sql`${table.useBy} > ${table.preparedAt}`,
    ),
  ],
);
