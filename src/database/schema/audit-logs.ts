import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { auditActionEnum, auditResourceTypeEnum } from './enums';
import { users } from './users';

/**
 * Append-only audit history for sensitive platform and organization actions.
 * Application code must insert only — no updates or deletes.
 * resourceId is polymorphic (no FK); interpret via resourceType.
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    action: auditActionEnum('action').notNull(),
    resourceType: auditResourceTypeEnum('resource_type').notNull(),
    resourceId: uuid('resource_id').notNull(),
    beforeState: jsonb('before_state').$type<Record<string, unknown>>(),
    afterState: jsonb('after_state').$type<Record<string, unknown>>(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    requestId: text('request_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('audit_logs_created_at_id_idx').on(
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('audit_logs_actor_user_id_created_at_id_idx').on(
      table.actorUserId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('audit_logs_resource_type_resource_id_created_at_id_idx').on(
      table.resourceType,
      table.resourceId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
  ],
);
