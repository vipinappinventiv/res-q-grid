import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { organizationJoinRequestStatusEnum } from './enums';
import { organizations } from './organizations';
import { users } from './users';

/**
 * Application writes must set `updated_at` to now() on every update.
 * One PENDING request per user per organization (partial unique index).
 * APPROVED/REJECTED require reviewer metadata; PENDING/CANCELLED must not.
 */
export const organizationJoinRequests = pgTable(
  'organization_join_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    message: text('message'),
    status: organizationJoinRequestStatusEnum('status').notNull(),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true, mode: 'date' }),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'organization_join_requests_review_metadata_check',
      sql`
        (
          ${table.status} in ('APPROVED', 'REJECTED')
          and ${table.reviewedByUserId} is not null
          and ${table.reviewedAt} is not null
        )
        or (
          ${table.status} in ('PENDING', 'CANCELLED')
          and ${table.reviewedByUserId} is null
          and ${table.reviewedAt} is null
        )
      `,
    ),
    check(
      'organization_join_requests_message_length_check',
      sql`${table.message} is null or char_length(${table.message}) <= 500`,
    ),
    check(
      'organization_join_requests_review_note_length_check',
      sql`${table.reviewNote} is null or char_length(${table.reviewNote}) <= 500`,
    ),
    uniqueIndex('organization_join_requests_one_pending_per_user_org_uidx')
      .on(table.organizationId, table.userId)
      .where(sql`${table.status} = 'PENDING'`),
    index('organization_join_requests_org_status_created_id_idx').on(
      table.organizationId,
      table.status,
      table.createdAt,
      table.id,
    ),
    index('organization_join_requests_user_status_created_id_idx').on(
      table.userId,
      table.status,
      table.createdAt,
      table.id,
    ),
  ],
);
