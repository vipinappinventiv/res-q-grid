import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type {
  DatabaseExecutor,
  DatabaseTransaction,
} from '../database.service';
import { organizations } from '../schema';

export type OrganizationRecord = Pick<
  typeof organizations.$inferSelect,
  'id' | 'name' | 'type' | 'capability' | 'status' | 'approvedAt'
>;

const organizationRecordSelect = {
  id: organizations.id,
  name: organizations.name,
  type: organizations.type,
  capability: organizations.capability,
  status: organizations.status,
  approvedAt: organizations.approvedAt,
} as const;

@Injectable()
export class OrganizationRepository {
  async findById(
    executor: DatabaseExecutor,
    organizationId: string,
  ): Promise<OrganizationRecord | undefined> {
    const [organization] = await executor
      .select(organizationRecordSelect)
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    return organization;
  }

  /** Locks the organization row until the transaction ends. */
  async lockById(
    tx: DatabaseTransaction,
    organizationId: string,
  ): Promise<OrganizationRecord | undefined> {
    const [organization] = await tx
      .select(organizationRecordSelect)
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1)
      .for('update');
    return organization;
  }
}
