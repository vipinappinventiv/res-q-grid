import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  pgTable,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { donations } from './donations';
import { donationDropoffStatusEnum } from './enums';
import { organizationLocations } from './organization-locations';
import { organizations } from './organizations';

/**
 * Collection Center drop-off. Center eligibility and the 50 km rule are
 * validated by the backend. Application writes must set `updated_at`.
 *
 * Verification may be finalized only while the drop-off is PENDING_VERIFICATION.
 * VERIFIED requires that finalized verification, and a drop-off verification
 * cannot commit unless the drop-off is VERIFIED. Once verified, the drop-off's
 * donation and center are frozen and its status may only stay VERIFIED
 * (migration 0009).
 *
 * The center must be the donation's `receiver_organization_id`. Migration 0009
 * declares that foreign key DEFERRABLE INITIALLY IMMEDIATE, which Drizzle cannot
 * express. To move a donation to another center, run
 * `SET CONSTRAINTS donation_dropoffs_donation_receiver_fk DEFERRED` in the
 * transaction, then update both rows.
 */
export const donationDropoffs = pgTable(
  'donation_dropoffs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    donationId: uuid('donation_id')
      .notNull()
      .unique()
      .references(() => donations.id, { onDelete: 'restrict' }),
    collectionCenterOrganizationId: uuid(
      'collection_center_organization_id',
    ).notNull(),
    collectionCenterLocationId: uuid('collection_center_location_id').notNull(),
    status: donationDropoffStatusEnum('status')
      .notNull()
      .default('AWAITING_DROPOFF'),
    arrivedAt: timestamp('arrived_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'donation_dropoffs_donation_receiver_fk',
      columns: [table.donationId, table.collectionCenterOrganizationId],
      foreignColumns: [donations.id, donations.receiverOrganizationId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'donation_dropoffs_center_organization_fk',
      columns: [table.collectionCenterOrganizationId],
      foreignColumns: [organizations.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'donation_dropoffs_center_location_fk',
      columns: [table.collectionCenterLocationId],
      foreignColumns: [organizationLocations.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'donation_dropoffs_center_location_owner_fk',
      columns: [
        table.collectionCenterLocationId,
        table.collectionCenterOrganizationId,
      ],
      foreignColumns: [
        organizationLocations.id,
        organizationLocations.organizationId,
      ],
    }).onDelete('restrict'),
    check(
      'donation_dropoffs_arrived_at_check',
      sql`
        ${table.status} not in ('PENDING_VERIFICATION', 'VERIFIED')
        or ${table.arrivedAt} is not null
      `,
    ),
    unique('donation_dropoffs_id_donation_id_unique').on(
      table.id,
      table.donationId,
    ),
    index('donation_dropoffs_center_status_created_at_idx').on(
      table.collectionCenterOrganizationId,
      table.status,
      table.createdAt.desc(),
    ),
  ],
);
