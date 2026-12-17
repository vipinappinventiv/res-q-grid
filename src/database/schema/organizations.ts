import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  organizationCapabilityEnum,
  organizationStatusEnum,
  organizationTypeEnum,
} from './enums';
import { users } from './users';

/**
 * Application writes must set `updated_at` to now() on every update.
 * Status is set by the app (ACTIVE for household, PENDING_VERIFICATION otherwise).
 */
export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    type: organizationTypeEnum('type').notNull(),
    capability: organizationCapabilityEnum('capability').notNull(),
    status: organizationStatusEnum('status').notNull(),
    registrationNumber: text('registration_number'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'organizations_type_capability_check',
      sql`
        (
          ${table.type} in (
            'HOUSEHOLD',
            'RESTAURANT',
            'HOTEL',
            'GROCERY_STORE',
            'FOOD_BUSINESS',
            'EVENT_ORGANIZER',
            'OTHER'
          )
          and ${table.capability} = 'DONATE'
        )
        or (
          ${table.type} in (
            'NGO',
            'SHELTER',
            'COMMUNITY_KITCHEN',
            'COLLECTION_CENTER'
          )
          and ${table.capability} = 'RECEIVE'
        )
        or (
          ${table.type} = 'TRANSPORT_PROVIDER'
          and ${table.capability} = 'TRANSPORT'
        )
      `,
    ),
    index('organizations_status_type_idx').on(table.status, table.type),
    index('organizations_created_by_user_id_idx').on(table.createdByUserId),
    // GIN trigram index (`organizations_name_trgm_idx`) is created in SQL
    // migration 0003 — requires pg_trgm opclass not expressed here.
  ],
);
