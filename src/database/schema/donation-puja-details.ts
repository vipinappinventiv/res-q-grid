import { sql } from 'drizzle-orm';
import {
  check,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { donations } from './donations';

/**
 * One row per PUJA donation. Triggers in migration 0009 enforce the category
 * match, require an active catalog unit and its `quantity_precision`, and lock
 * the row once verification is finalized. Lock the parent donation `FOR UPDATE` before
 * writing (see `donations`). Application writes must set `updated_at` on every
 * update.
 */
export const donationPujaDetails = pgTable(
  'donation_puja_details',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    donationId: uuid('donation_id')
      .notNull()
      .unique()
      .references(() => donations.id, { onDelete: 'restrict' }),
    materialType: varchar('material_type').notNull(),
    materialName: varchar('material_name').notNull(),
    quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull(),
    unit: varchar('unit').notNull(),
    condition: varchar('condition').notNull(),
    freshness: varchar('freshness'),
    usableUntil: timestamp('usable_until', {
      withTimezone: true,
      mode: 'date',
    }),
    specialHandling: text('special_handling'),
    restrictions: text('restrictions'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('donation_puja_details_quantity_check', sql`${table.quantity} > 0`),
    check(
      'donation_puja_details_unit_canonical_check',
      sql`${table.unit} ~ '^[A-Z][A-Z0-9_]*$'`,
    ),
    check(
      'donation_puja_details_count_unit_whole_check',
      sql`${table.unit} not in ('PIECE', 'PAIR', 'SET') or ${table.quantity} = trunc(${table.quantity})`,
    ),
  ],
);
