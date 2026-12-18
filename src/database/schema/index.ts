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
 */

export * from './enums';
export * from './users';
export * from './organizations';
export * from './memberships';
export * from './sessions';
export * from './organization-locations';
export * from './organization-join-requests';
export * from './audit-logs';
