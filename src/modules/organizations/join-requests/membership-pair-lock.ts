import { sql } from 'drizzle-orm';
import { JOIN_REQUEST_MEMBERSHIP_LOCK_CLASS_ID } from '../../../constants/organization-join-request.constants';

type TxWithExecute = {
  execute: (query: ReturnType<typeof sql>) => Promise<unknown>;
};

/**
 * Serializes join-request submit and approve membership creation for one
 * (userId, organizationId) pair via a transaction-scoped advisory lock.
 *
 * Held until the current transaction commits or rolls back. Unrelated
 * user/org pairs are not blocked.
 */
export async function lockMembershipPair(
  tx: TxWithExecute,
  userId: string,
  organizationId: string,
): Promise<void> {
  const pairKey = `${userId}:${organizationId}`;
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(${JOIN_REQUEST_MEMBERSHIP_LOCK_CLASS_ID}, hashtext(${pairKey}))`,
  );
}
