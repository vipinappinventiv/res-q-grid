import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import {
  donationAvailabilityStateEnum,
  donationCategoryEnum,
  donationHandoverMethodEnum,
  donationStatusEnum,
} from './enums';
import {
  geographyPoint,
  organizationLocations,
} from './organization-locations';
import { organizations } from './organizations';
import { users } from './users';

/** Donor address copied at publish time. The point lives in `donor_location`. */
export interface DonationAddressSnapshot {
  addressLine1: string;
  addressLine2: string | null;
  landmark: string | null;
  contactName: string | null;
  contactPhone: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

/**
 * Application writes must set `updated_at` to now() on every update.
 * Donations are never hard-deleted.
 *
 * Triggers (SQL only, see migration 0009):
 * - `category` cannot change once the donation has detail rows
 *   (`donations_block_category_change`).
 * - `status` can become COMPLETED, PARTIALLY_ACCEPTED or REJECTED only after a
 *   matching verification is finalized (`donations_verified_lock`);
 * - once the verification is finalized, only `status`, `availability_state` and
 *   `updated_at` may change, and `status` can only become the value matching the
 *   verification outcome.
 *
 * Lock order: a transaction that inserts, updates or deletes detail rows,
 * changes a request or drop-off, or creates a verification, must first lock
 * this row with `SELECT ... FOR UPDATE`. The detail triggers take a shared lock
 * here, so two writers that skip this can deadlock.
 */
export const donations = pgTable(
  'donations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    donationCode: varchar('donation_code').notNull().unique(),
    donorOrganizationId: uuid('donor_organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    receiverOrganizationId: uuid('receiver_organization_id').references(
      () => organizations.id,
      { onDelete: 'restrict' },
    ),
    donorLocationId: uuid('donor_location_id').references(
      () => organizationLocations.id,
      { onDelete: 'restrict' },
    ),
    donorAddressSnapshot: jsonb(
      'donor_address_snapshot',
    ).$type<DonationAddressSnapshot>(),
    donorLocation: geographyPoint('donor_location'),
    category: donationCategoryEnum('category').notNull(),
    handoverMethod: donationHandoverMethodEnum('handover_method').notNull(),
    status: donationStatusEnum('status').notNull().default('PUBLISHED'),
    availabilityState: donationAvailabilityStateEnum('availability_state')
      .notNull()
      .default('ACTIVE'),
    description: text('description'),
    availableFrom: timestamp('available_from', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    availableUntil: timestamp('available_until', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    publishedAt: timestamp('published_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    firstRequestReceivedAt: timestamp('first_request_received_at', {
      withTimezone: true,
      mode: 'date',
    }),
    idempotencyKey: varchar('idempotency_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Ensures the selected donor location belongs to the same organization
    // that owns this donation.
    //
    // The simple FK on donorLocationId only verifies that the location exists.
    // This composite FK additionally verifies ownership:
    // donorLocationId + donorOrganizationId must match the same
    // organization_locations record.
    //
    // Example:
    // Donation belongs to ORG-A and uses LOC-1 (owned by ORG-A) → allowed.
    // Donation belongs to ORG-A and uses LOC-3 (owned by ORG-B) → rejected.
    //
    // ON DELETE RESTRICT prevents deleting a location that is referenced
    // by an existing donation.
    foreignKey({
      name: 'donations_donor_location_owner_fk',
      columns: [table.donorLocationId, table.donorOrganizationId],
      foreignColumns: [
        organizationLocations.id,
        organizationLocations.organizationId,
      ],
    }).onDelete('restrict'),
    check(
      'donations_availability_window_check',
      sql`${table.availableUntil} > ${table.availableFrom}`,
    ),
    check(
      'donations_home_pickup_location_check',
      sql`
        ${table.handoverMethod} <> 'HOME_PICKUP'
        or (
          ${table.donorLocationId} is not null
          and ${table.donorAddressSnapshot} is not null
          and ${table.donorLocation} is not null
        )
      `,
    ),
    check(
      'donations_dropoff_receiver_check',
      sql`
        ${table.handoverMethod} <> 'COLLECTION_CENTER_DROPOFF'
        or ${table.receiverOrganizationId} is not null
      `,
    ),
    unique('donations_donor_organization_id_idempotency_key_unique').on(
      table.donorOrganizationId,
      table.idempotencyKey,
    ),
    // Target of the foreign key that keeps a drop-off at the donation's center.
    unique('donations_id_receiver_organization_id_unique').on(
      table.id,
      table.receiverOrganizationId,
    ),
    index('donations_donor_organization_id_created_at_id_idx').on(
      table.donorOrganizationId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('donations_receiver_organization_id_idx').on(
      table.receiverOrganizationId,
    ),
    index('donations_status_availability_state_available_until_idx').on(
      table.status,
      table.availabilityState,
      table.availableUntil,
    ),
    index('donations_donor_location_gix')
      .using('gist', table.donorLocation)
      .where(sql`${table.donorLocation} is not null`),
  ],
);
