import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { donationDropoffs } from './donation-dropoffs';
import { donationRequests } from './donation-requests';
import { donations, type DonationAddressSnapshot } from './donations';
import { donationVerificationOutcomeEnum } from './enums';
import { users } from './users';

/** Receiver address copied from its location at finalization. */
export interface ReceiverAddressSnapshot extends DonationAddressSnapshot {
  latitude: number;
  longitude: number;
}

/**
 * The single final verification of a donation. The composite keys keep the
 * request or drop-off on the same donation.
 *
 * A row is built and finalized in ONE transaction:
 *   1. SELECT the donation FOR UPDATE.
 *   2. NGO pickup: the donation must be HOME_PICKUP, the request COORDINATED,
 *      `donations.receiver_organization_id` its organization, and that
 *      organization an NGO, SHELTER or COMMUNITY_KITCHEN.
 *      Drop-off: the donation must be COLLECTION_CENTER_DROPOFF, the drop-off
 *      PENDING_VERIFICATION, the donation receiver its center, and that
 *      organization a COLLECTION_CENTER.
 *   3. INSERT the verification with `finalized_at` NULL.
 *   4. INSERT one line per food/puja detail or clothing item.
 *   5. UPDATE the verification SET finalized_at = now().
 *   6. UPDATE the donation status to match the outcome: FULLY_ACCEPTED is
 *      COMPLETED, PARTIALLY_ACCEPTED and REJECTED keep their names.
 *   7. Drop-off status, certificate (only if something was accepted), events
 *      and audit.
 *   8. COMMIT.
 *
 * Triggers in migration 0009 enforce this. Step 5 checks step 2, fills
 * `receiver_address_snapshot` (any value written by the caller is replaced),
 * requires a matching line for every detail row and checks the outcome against
 * the accepted quantities. COMMIT fails if the row is unfinalized or the
 * donation status disagrees. From step 5 the verification, its lines, the
 * detail rows and the donation (except `status`, `availability_state` and
 * `updated_at`) are locked. The request stays COORDINATED with the same
 * receiver and location; a drop-off verification cannot commit unless that
 * drop-off is VERIFIED. The receiver's location itself stays editable.
 */
export const donationVerifications = pgTable(
  'donation_verifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    donationId: uuid('donation_id')
      .notNull()
      .unique()
      .references(() => donations.id, { onDelete: 'restrict' }),
    donationRequestId: uuid('donation_request_id'),
    donationDropoffId: uuid('donation_dropoff_id'),
    verifiedByUserId: uuid('verified_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    outcome: donationVerificationOutcomeEnum('outcome').notNull(),
    verificationNotes: text('verification_notes'),
    verifiedAt: timestamp('verified_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    /** NULL only while the creating transaction is still adding lines. */
    finalizedAt: timestamp('finalized_at', {
      withTimezone: true,
      mode: 'date',
    }),
    /** Written by the finalize trigger. */
    receiverAddressSnapshot: jsonb(
      'receiver_address_snapshot',
    ).$type<ReceiverAddressSnapshot>(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'donation_verifications_request_fk',
      columns: [table.donationRequestId],
      foreignColumns: [donationRequests.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'donation_verifications_request_donation_fk',
      columns: [table.donationRequestId, table.donationId],
      foreignColumns: [donationRequests.id, donationRequests.donationId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'donation_verifications_dropoff_fk',
      columns: [table.donationDropoffId],
      foreignColumns: [donationDropoffs.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'donation_verifications_dropoff_donation_fk',
      columns: [table.donationDropoffId, table.donationId],
      foreignColumns: [donationDropoffs.id, donationDropoffs.donationId],
    }).onDelete('restrict'),
    //num_nonnulls() PostgreSQL ka function hai. Ye count karta hai ki diye gaye columns mein kitni values NULL nahi hain.
    check(
      'donation_verifications_one_source_check',
      sql`num_nonnulls(${table.donationRequestId}, ${table.donationDropoffId}) = 1`,
    ),
    check(
      'donation_verifications_finalized_snapshot_check',
      sql`${table.finalizedAt} is null or ${table.receiverAddressSnapshot} is not null`,
    ),
  ],
);
