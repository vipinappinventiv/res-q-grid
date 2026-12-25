import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { donations } from './donations';
import { donationRequestStatusEnum } from './enums';
import { organizationLocations } from './organization-locations';
import { organizations } from './organizations';
import { users } from './users';

/**
 * NGO requests for the full donated quantity. A re-request is a new row.
 * Application writes must set `updated_at` on every update.
 *
 * Once a request is verified, migration 0009 freezes its status, donation,
 * receiver organization and receiver location. A request cannot be inserted or
 * moved onto a donation that already has a finalized verification.
 */
export const donationRequests = pgTable(
  'donation_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    donationId: uuid('donation_id')
      .notNull()
      .references(() => donations.id, { onDelete: 'restrict' }),
    receiverOrganizationId: uuid('receiver_organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    receiverLocationId: uuid('receiver_location_id').notNull(),
    requestedByUserId: uuid('requested_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: donationRequestStatusEnum('status').notNull().default('PENDING'),
    message: text('message'),
    coordinationDeadlineAt: timestamp('coordination_deadline_at', {
      withTimezone: true,
      mode: 'date',
    }),
    coordinationConfirmedAt: timestamp('coordination_confirmed_at', {
      withTimezone: true,
      mode: 'date',
    }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'donation_requests_receiver_location_fk',
      columns: [table.receiverLocationId],
      foreignColumns: [organizationLocations.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'donation_requests_receiver_location_owner_fk',
      columns: [table.receiverLocationId, table.receiverOrganizationId],
      foreignColumns: [
        organizationLocations.id,
        organizationLocations.organizationId,
      ],
    }).onDelete('restrict'),
    check(
      'donation_requests_coordination_deadline_check',
      sql`
        ${table.status} <> 'COORDINATION_PENDING'
        or ${table.coordinationDeadlineAt} is not null
      `,
    ),
    check(
      'donation_requests_coordination_confirmed_check',
      sql`
        ${table.status} <> 'COORDINATED'
        or ${table.coordinationConfirmedAt} is not null
      `,
    ),
    unique('donation_requests_id_donation_id_unique').on(
      table.id,
      table.donationId,
    ),
    uniqueIndex('donation_requests_one_active_per_receiver_uidx')
      .on(table.donationId, table.receiverOrganizationId)
      .where(
        sql`${table.status} in ('PENDING', 'COORDINATION_PENDING', 'COORDINATED')`,
      ),
    uniqueIndex('donation_requests_one_coordination_pending_uidx')
      .on(table.donationId)
      .where(sql`${table.status} = 'COORDINATION_PENDING'`),
    // One accepted receiver per donation, before and after confirmation.
    uniqueIndex('donation_requests_one_accepted_receiver_uidx')
      .on(table.donationId)
      .where(sql`${table.status} in ('COORDINATION_PENDING', 'COORDINATED')`),
    index('donation_requests_donation_id_created_at_idx').on(
      table.donationId,
      table.createdAt.desc(),
    ),
    index('donation_requests_receiver_status_created_at_idx').on(
      table.receiverOrganizationId,
      table.status,
      table.createdAt.desc(),
    ),
  ],
);
