import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { donationUploadAssetStatusEnum } from './enums';
import { organizations } from './organizations';
import { users } from './users';

/**
 * The only place Cloudinary metadata is stored. TEMPORARY rows past
 * `expires_at` may be cleaned up; ATTACHED rows must not be.
 */
export const donationUploadAssets = pgTable(
  'donation_upload_assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    donorOrganizationId: uuid('donor_organization_id').notNull(),
    uploadedByUserId: uuid('uploaded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    provider: varchar('provider').notNull().default('CLOUDINARY'),
    publicId: varchar('public_id').notNull().unique(),
    secureUrl: text('secure_url').notNull(),
    fileFormat: varchar('file_format').notNull(),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }).notNull(),
    status: donationUploadAssetStatusEnum('status')
      .notNull()
      .default('TEMPORARY'),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'donation_upload_assets_donor_organization_fk',
      columns: [table.donorOrganizationId],
      foreignColumns: [organizations.id],
    }).onDelete('restrict'),
    check(
      'donation_upload_assets_file_size_check',
      sql`${table.fileSizeBytes} > 0`,
    ),
    check(
      'donation_upload_assets_file_format_check',
      sql`${table.fileFormat} in ('jpg', 'png', 'webp')`,
    ),
  ],
);
