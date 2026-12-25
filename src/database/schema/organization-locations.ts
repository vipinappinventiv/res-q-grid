import { sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { locationStatusEnum } from './enums';
import { organizations } from './organizations';

/**
 * PostGIS geography is the only stored geospatial value.
 * Callers pass lat/lng; the write path builds this point. Reads derive coordinates from it.
 */
export const geographyPoint = customType<{
  data: string;
  driverData: string;
}>({
  dataType() {
    return 'geography(Point,4326)';
  },
});

/**
 * Application writes must set `updated_at` to now() on every update.
 * Soft-deactivate with status INACTIVE; do not hard-delete for normal operations.
 */
export const organizationLocations = pgTable(
  'organization_locations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    addressLine1: text('address_line1').notNull(),
    addressLine2: text('address_line2'),
    city: text('city').notNull(),
    state: text('state').notNull(),
    postalCode: text('postal_code').notNull(),
    country: text('country').notNull(),
    landmark: varchar('landmark'),
    contactName: varchar('contact_name'),
    contactPhone: varchar('contact_phone'),
    location: geographyPoint('location').notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
    status: locationStatusEnum('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Target of composite foreign keys that prove a location's owner.
    unique('organization_locations_id_organization_id_unique').on(
      table.id,
      table.organizationId,
    ),
    uniqueIndex('organization_locations_one_active_primary_uidx')
      .on(table.organizationId)
      .where(sql`${table.isPrimary} = true and ${table.status} = 'ACTIVE'`),
    index('organization_locations_organization_id_status_idx').on(
      table.organizationId,
      table.status,
    ),
    index('organization_locations_location_gix').using('gist', table.location),
    // Expression index on lower(city) (`organization_locations_city_lower_idx`)
    // is created in SQL migration 0003 alongside pg_trgm setup.
  ],
);
