import { sql } from 'drizzle-orm';
import {
  check,
  pgSequence,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { donations } from './donations';

/** Supplies the running part of RG-CERT-YYYY-000001. Gaps are acceptable. */
export const donationCertificateNumberSeq = pgSequence(
  'donation_certificate_number_seq',
);

/**
 * Quantities are read from the verification, never copied here.
 *
 * Triggers in migration 0009 allow an INSERT only when the donation has a
 * finalized verification with an accepted quantity above zero, and reject
 * UPDATE, DELETE and TRUNCATE.
 */
export const donationCertificates = pgTable(
  'donation_certificates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    donationId: uuid('donation_id')
      .notNull()
      .unique()
      .references(() => donations.id, { onDelete: 'restrict' }),
    certificateNumber: varchar('certificate_number').notNull().unique(),
    issuedAt: timestamp('issued_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'donation_certificates_number_format_check',
      sql`${table.certificateNumber} ~ '^RG-CERT-[0-9]{4}-[0-9]{6,}$'`,
    ),
  ],
);
