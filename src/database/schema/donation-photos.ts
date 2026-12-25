import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  pgTable,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { donationUploadAssets } from './donation-upload-assets';
import { donations } from './donations';

/** Two slots per donation, so concurrent inserts cannot exceed two photos. */
export const donationPhotos = pgTable(
  'donation_photos',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    donationId: uuid('donation_id')
      .notNull()
      .references(() => donations.id, { onDelete: 'restrict' }),
    uploadAssetId: uuid('upload_asset_id')
      .notNull()
      .unique()
      .references(() => donationUploadAssets.id, { onDelete: 'restrict' }),
    sortOrder: integer('sort_order').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'donation_photos_sort_order_check',
      sql`${table.sortOrder} in (1, 2)`,
    ),
    unique('donation_photos_donation_id_sort_order_unique').on(
      table.donationId,
      table.sortOrder,
    ),
  ],
);
