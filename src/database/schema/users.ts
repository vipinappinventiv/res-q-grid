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

// ============================================================
// INDEX aur B-TREE
// ============================================================
//
// Maan lo hamare paas books table hai:
//
//   ROW ID    BOOK NAME    AUTHOR
//   -----------------------------
//     1       Java         Rahul
//     2       React        Amit
//     3       Angular      Ravi
//
// INDEX kya hai?
// --------------
// Index ek alag search structure hai jo database ko data
// jaldi search karne mein help karta hai.
//
// B-TREE kya hai?
// ---------------
// B-Tree index ko organize karne ka ek tarika hai.
// PostgreSQL mein normal index ka default method B-Tree hai.
//
// .on(table.bookName) ka matlab:
// --------------------------------
// Hum bookName column ke basis par index bana rahe hain.
//
// Iska matlab B-Tree index mein bookName ki values
// INDEX KEYS ke roop mein store hongi.
//
// Lekin sirf bookName values nahi hongi.
// Har value ke saath original table ki row ka reference
// bhi store hota hai.
//
// Conceptually B-Tree index ka data:
//
//   INDEX KEY (bookName)    ROW REFERENCE
//   ------------------------------------
//   Angular                 Row 3
//   Java                    Row 1
//   React                   Row 2
//
// Dhyan do:
// - bookName = Index ki key/value.
// - Row Reference = Original table mein record kahan hai.
// - Author = Index mein nahi hai, kyunki humne sirf bookName
//   column par index banaya hai.
//
// Jab database ko React search karna ho:
// 1. B-Tree index mein React search karega.
// 2. Uske saath Row 2 ka reference milega.
// 3. Original table se Row 2 ka poora record read karega.
//
// Is tarah poori table ko ek-ek row scan karne ki zarurat
// kam ho sakti hai.
//
// NOTE:
// Upar diya gaya diagram sirf samjhane ke liye hai.
// Actual PostgreSQL B-Tree nodes mein multiple keys ho sakti hain.
//
// ============================================================
// INDEX DEFINITION
// ============================================================

// 'books_name_idx' = Index ka naam.
// .on(table.bookName) = bookName column ko index key banana.
// PostgreSQL default B-Tree method use karega.
//
// Ye normal index hai, isliye duplicate bookName values allowed hain.

//index('books_name_idx').on(table.bookName)

//1. Normal Index: Searching/query performance improve karna. (index('users_platform_role_idx'))
//2. Unique Index: Duplicate values ko prevent karna + searching mein bhi help kar sakta hai. (uniqueIndex('users_single_super_admin_idx'))
//3. unique() = database mein uniqueness ka rule.
//4. uniqueIndex() = uniqueness rule + index-specific control, jaise WHERE.
