import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { membershipRoleEnum, membershipStatusEnum } from './enums';
import { organizations } from './organizations';
import { users } from './users';

/**
 * Application writes must set `updated_at` to now() on every update.
 * Leave: set status INACTIVE and ended_at. Rejoin: insert a new ACTIVE row.
 */
export const memberships = pgTable(
  'memberships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    role: membershipRoleEnum('role').notNull(),
    status: membershipStatusEnum('status').notNull().default('ACTIVE'),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'memberships_ended_at_consistency_check',
      sql`
        (
          ${table.status} = 'ACTIVE'
          and ${table.endedAt} is null
        )
        or (
          ${table.status} = 'INACTIVE'
          and ${table.endedAt} is not null
        )
      `,
    ),
    uniqueIndex('memberships_one_active_per_user_org_uidx')
      .on(table.userId, table.organizationId)
      .where(sql`${table.status} = 'ACTIVE'`),
    index('memberships_organization_id_status_idx').on(
      table.organizationId,
      table.status,
    ),
    index('memberships_user_id_status_idx').on(table.userId, table.status),
  ],
);
