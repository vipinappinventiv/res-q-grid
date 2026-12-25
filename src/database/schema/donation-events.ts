import { index, jsonb, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { donations } from './donations';
import { donationEventTypeEnum, donationStatusEnum } from './enums';
import { organizations } from './organizations';
import { users } from './users';

/**
 * Append-only timeline shown to users, separate from audit_logs.
 * A null actor means the system (cron) caused the event.
 */
export const donationEvents = pgTable(
  'donation_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    donationId: uuid('donation_id')
      .notNull()
      .references(() => donations.id, { onDelete: 'restrict' }),
    eventType: donationEventTypeEnum('event_type').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    actorOrganizationId: uuid('actor_organization_id').references(
      () => organizations.id,
      { onDelete: 'restrict' },
    ),
    fromStatus: donationStatusEnum('from_status'),
    toStatus: donationStatusEnum('to_status'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('donation_events_donation_id_created_at_id_idx').on(
      table.donationId,
      table.createdAt,
      table.id,
    ),
  ],
);
