import {
  boolean,
  foreignKey,
  pgTable,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { donationCategoryEnum } from './enums';
import { organizations } from './organizations';

/**
 * Settings, not history: rows are created by a trigger for every RECEIVE
 * organization (migration 0009) and go away with it.
 * Application writes must set `updated_at` on every update.
 */
export const organizationReceivingCategories = pgTable(
  'organization_receiving_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').notNull(),
    category: donationCategoryEnum('category').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'organization_receiving_categories_organization_fk',
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
    }).onDelete('cascade'),
    unique('organization_receiving_categories_org_category_unique').on(
      table.organizationId,
      table.category,
    ),
  ],
);
