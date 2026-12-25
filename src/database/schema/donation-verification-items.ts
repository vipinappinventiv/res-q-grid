import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { donationClothingItems } from './donation-clothing-items';
import { donationFoodDetails } from './donation-food-details';
import { donationPujaDetails } from './donation-puja-details';
import { donationVerifications } from './donation-verifications';

/**
 * One line per verified detail or clothing item. Triggers in migration 0009
 * require the line to match its source row's donation, unit and quantity, and
 * reject every INSERT, UPDATE and DELETE once the verification is finalized
 * (see `donation_verifications` for the transaction sequence). Units PIECE,
 * PAIR and SET take whole accepted quantities.
 */
export const donationVerificationItems = pgTable(
  'donation_verification_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    verificationId: uuid('verification_id').notNull(),
    donationFoodDetailId: uuid('donation_food_detail_id'),
    donationClothingItemId: uuid('donation_clothing_item_id'),
    donationPujaDetailId: uuid('donation_puja_detail_id'),
    declaredQuantity: numeric('declared_quantity', {
      precision: 12,
      scale: 3,
    }).notNull(),
    acceptedQuantity: numeric('accepted_quantity', {
      precision: 12,
      scale: 3,
    }).notNull(),
    unit: varchar('unit').notNull(),
    condition: varchar('condition'),
    rejectionReason: text('rejection_reason'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'donation_verification_items_verification_fk',
      columns: [table.verificationId],
      foreignColumns: [donationVerifications.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'donation_verification_items_food_detail_fk',
      columns: [table.donationFoodDetailId],
      foreignColumns: [donationFoodDetails.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'donation_verification_items_clothing_item_fk',
      columns: [table.donationClothingItemId],
      foreignColumns: [donationClothingItems.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'donation_verification_items_puja_detail_fk',
      columns: [table.donationPujaDetailId],
      foreignColumns: [donationPujaDetails.id],
    }).onDelete('restrict'),
    check(
      'donation_verification_items_one_target_check',
      sql`num_nonnulls(${table.donationFoodDetailId}, ${table.donationClothingItemId}, ${table.donationPujaDetailId}) = 1`,
    ),
    check(
      'donation_verification_items_declared_quantity_check',
      sql`${table.declaredQuantity} > 0`,
    ),
    check(
      'donation_verification_items_accepted_quantity_check',
      sql`${table.acceptedQuantity} >= 0 and ${table.acceptedQuantity} <= ${table.declaredQuantity}`,
    ),
    check(
      'donation_verification_items_count_unit_whole_check',
      sql`${table.unit} not in ('PIECE', 'PAIR', 'SET') or ${table.acceptedQuantity} = trunc(${table.acceptedQuantity})`,
    ),
    check(
      'donation_verification_items_rejection_reason_check',
      sql`
        ${table.acceptedQuantity} = ${table.declaredQuantity}
        or ${table.rejectionReason} is not null
      `,
    ),
    uniqueIndex('donation_verification_items_food_detail_uidx')
      .on(table.donationFoodDetailId)
      .where(sql`${table.donationFoodDetailId} is not null`),
    uniqueIndex('donation_verification_items_clothing_item_uidx')
      .on(table.donationClothingItemId)
      .where(sql`${table.donationClothingItemId} is not null`),
    uniqueIndex('donation_verification_items_puja_detail_uidx')
      .on(table.donationPujaDetailId)
      .where(sql`${table.donationPujaDetailId} is not null`),
  ],
);
