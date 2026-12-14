import { sql } from 'drizzle-orm';
import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { platformRoleEnum, userStatusEnum } from './enums';

/**
 * Application writes must set `updated_at` to now() on every update.
 * Phone must be stored as E.164 before insert/update.
 * Email must be stored lowercase before insert/update.
 */
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fullName: text('full_name').notNull(),
    phone: text('phone').notNull().unique(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    platformRole: platformRoleEnum('platform_role').notNull().default('USER'),
    status: userStatusEnum('status').notNull().default('ACTIVE'),
    otpVerifiedAt: timestamp('otp_verified_at', {
      withTimezone: true,
      mode: 'date',
    }),
    profilePicUrl: text('profile_pic_url'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('users_platform_role_idx').on(table.platformRole),
    uniqueIndex('users_single_super_admin_idx')
      .on(table.platformRole)
      .where(sql`${table.platformRole} = 'SUPER_ADMIN'`),
  ],
);
