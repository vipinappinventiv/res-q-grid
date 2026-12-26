import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type {
  DatabaseExecutor,
  DatabaseTransaction,
} from '../database.service';
import { memberships } from '../schema';

export type ActiveMembershipRecord = Pick<
  typeof memberships.$inferSelect,
  'id' | 'userId' | 'organizationId' | 'role'
>;

const activeMembershipSelect = {
  id: memberships.id,
  userId: memberships.userId,
  organizationId: memberships.organizationId,
  role: memberships.role,
} as const;

const isActiveMembership = (userId: string, organizationId: string) =>
  and(
    eq(memberships.userId, userId),
    eq(memberships.organizationId, organizationId),
    eq(memberships.status, 'ACTIVE'),
  );

@Injectable()
export class MembershipRepository {
  async findActive(
    executor: DatabaseExecutor,
    userId: string,
    organizationId: string,
  ): Promise<ActiveMembershipRecord | undefined> {
    const [membership] = await executor
      .select(activeMembershipSelect)
      .from(memberships)
      .where(isActiveMembership(userId, organizationId))
      .limit(1);
    return membership;
  }

  /** Locks the ACTIVE membership row until the transaction ends. */
  async lockActive(
    tx: DatabaseTransaction,
    userId: string,
    organizationId: string,
  ): Promise<ActiveMembershipRecord | undefined> {
    const [membership] = await tx
      .select(activeMembershipSelect)
      .from(memberships)
      .where(isActiveMembership(userId, organizationId))
      .limit(1)
      .for('update');
    return membership;
  }
}
