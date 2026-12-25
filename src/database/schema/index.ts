/**
 * Identity schema for ResQGrid.
 *
 * updated_at: every application update to a row that has updated_at must set
 * that column to the current timestamp. There is no database trigger for this.
 *
 * Normalization (enforced when write APIs exist):
 * - phone: E.164 before uniqueness
 * - email: lowercase before uniqueness
 *
 * Sessions: store token_hash only. Bearer (mobile) and HttpOnly cookie (admin)
 * are transport choices for the same opaque token.
 *
 * SQL-only objects: the donation triggers, their functions, the receiving
 * category backfill and the DEFERRABLE clause exist only in
 * `drizzle/0009_donations.sql`. Drizzle snapshots do not record them, so
 * `drizzle-kit push` will not create them. Build databases with the migrations.
 */

export * from './enums';
export * from './users';
export * from './organizations';
export * from './memberships';
export * from './sessions';
export * from './organization-locations';
export * from './organization-join-requests';
export * from './audit-logs';
export * from './donations';
export * from './donation-food-details';
export * from './donation-clothing-items';
export * from './donation-puja-details';
export * from './donation-upload-assets';
export * from './donation-photos';
export * from './donation-catalog-options';
export * from './organization-receiving-categories';
export * from './donation-requests';
export * from './donation-dropoffs';
export * from './donation-verifications';
export * from './donation-verification-items';
export * from './donation-certificates';
export * from './donation-events';
