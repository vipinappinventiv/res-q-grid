CREATE TYPE "public"."donation_availability_state" AS ENUM('ACTIVE', 'AWAITING_REPUBLISH', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."donation_category" AS ENUM('FOOD', 'CLOTHING', 'PUJA');--> statement-breakpoint
CREATE TYPE "public"."donation_dropoff_status" AS ENUM('AWAITING_DROPOFF', 'PENDING_VERIFICATION', 'VERIFIED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."donation_event_type" AS ENUM('DONATION_PUBLISHED', 'DONATION_UPDATED', 'DONATION_CANCELLED', 'DONATION_EXPIRED', 'REQUEST_RECEIVED', 'REQUEST_ACCEPTED', 'REQUEST_REJECTED', 'COORDINATION_CONFIRMED', 'COORDINATION_EXPIRED', 'OTHER_REQUESTS_CLOSED', 'DONATION_VERIFIED', 'DONATION_REPUBLISH_REQUESTED', 'DONATION_REPUBLISHED');--> statement-breakpoint
CREATE TYPE "public"."donation_handover_method" AS ENUM('HOME_PICKUP', 'COLLECTION_CENTER_DROPOFF');--> statement-breakpoint
CREATE TYPE "public"."donation_request_status" AS ENUM('PENDING', 'COORDINATION_PENDING', 'COORDINATED', 'EXPIRED', 'REJECTED', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."donation_status" AS ENUM('PUBLISHED', 'IN_PROGRESS', 'COMPLETED', 'PARTIALLY_ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."donation_upload_asset_status" AS ENUM('TEMPORARY', 'ATTACHED', 'DELETED');--> statement-breakpoint
CREATE TYPE "public"."donation_verification_outcome" AS ENUM('FULLY_ACCEPTED', 'PARTIALLY_ACCEPTED', 'REJECTED');--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'DONATION_PUBLISHED';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'DONATION_UPDATED';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'DONATION_CANCELLED';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'DONATION_REPUBLISHED';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'DONATION_REQUEST_ACCEPTED';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'DONATION_REQUEST_REJECTED';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'DONATION_VERIFIED';--> statement-breakpoint
ALTER TYPE "public"."audit_resource_type" ADD VALUE 'DONATION';--> statement-breakpoint
ALTER TYPE "public"."audit_resource_type" ADD VALUE 'DONATION_REQUEST';--> statement-breakpoint
CREATE SEQUENCE "public"."donation_certificate_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "donations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donation_code" varchar NOT NULL,
	"donor_organization_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"receiver_organization_id" uuid,
	"donor_location_id" uuid,
	"donor_address_snapshot" jsonb,
	"donor_location" geography(Point,4326),
	"category" "donation_category" NOT NULL,
	"handover_method" "donation_handover_method" NOT NULL,
	"status" "donation_status" DEFAULT 'PUBLISHED' NOT NULL,
	"availability_state" "donation_availability_state" DEFAULT 'ACTIVE' NOT NULL,
	"description" text,
	"available_from" timestamp with time zone NOT NULL,
	"available_until" timestamp with time zone NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"first_request_received_at" timestamp with time zone,
	"idempotency_key" varchar NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donations_donation_code_unique" UNIQUE("donation_code"),
	CONSTRAINT "donations_donor_organization_id_idempotency_key_unique" UNIQUE("donor_organization_id","idempotency_key"),
	CONSTRAINT "donations_id_receiver_organization_id_unique" UNIQUE("id","receiver_organization_id"),
	CONSTRAINT "donations_availability_window_check" CHECK ("donations"."available_until" > "donations"."available_from"),
	CONSTRAINT "donations_home_pickup_location_check" CHECK (
        "donations"."handover_method" <> 'HOME_PICKUP'
        or (
          "donations"."donor_location_id" is not null
          and "donations"."donor_address_snapshot" is not null
          and "donations"."donor_location" is not null
        )
      ),
	CONSTRAINT "donations_dropoff_receiver_check" CHECK (
        "donations"."handover_method" <> 'COLLECTION_CENTER_DROPOFF'
        or "donations"."receiver_organization_id" is not null
      )
);
--> statement-breakpoint
CREATE TABLE "donation_food_details" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donation_id" uuid NOT NULL,
	"food_name" varchar NOT NULL,
	"food_type" varchar NOT NULL,
	"quantity" numeric(12, 3) NOT NULL,
	"unit" varchar NOT NULL,
	"prepared_at" timestamp with time zone NOT NULL,
	"use_by" timestamp with time zone NOT NULL,
	"storage_condition" varchar NOT NULL,
	"dietary_type" varchar NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_food_details_donation_id_unique" UNIQUE("donation_id"),
	CONSTRAINT "donation_food_details_quantity_check" CHECK ("donation_food_details"."quantity" > 0),
	CONSTRAINT "donation_food_details_unit_canonical_check" CHECK ("donation_food_details"."unit" ~ '^[A-Z][A-Z0-9_]*$'),
	CONSTRAINT "donation_food_details_count_unit_whole_check" CHECK ("donation_food_details"."unit" not in ('PIECE', 'PAIR', 'SET') or "donation_food_details"."quantity" = trunc("donation_food_details"."quantity")),
	CONSTRAINT "donation_food_details_use_by_check" CHECK ("donation_food_details"."use_by" > "donation_food_details"."prepared_at")
);
--> statement-breakpoint
CREATE TABLE "donation_clothing_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donation_id" uuid NOT NULL,
	"item_type" varchar NOT NULL,
	"suitable_for" varchar NOT NULL,
	"age_group" varchar NOT NULL,
	"size" varchar,
	"quantity" numeric(12, 3) NOT NULL,
	"unit" varchar NOT NULL,
	"condition" varchar NOT NULL,
	"season" varchar NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_clothing_items_donation_id_sort_order_unique" UNIQUE("donation_id","sort_order"),
	CONSTRAINT "donation_clothing_items_quantity_check" CHECK ("donation_clothing_items"."quantity" > 0),
	CONSTRAINT "donation_clothing_items_unit_canonical_check" CHECK ("donation_clothing_items"."unit" ~ '^[A-Z][A-Z0-9_]*$'),
	CONSTRAINT "donation_clothing_items_count_unit_whole_check" CHECK ("donation_clothing_items"."unit" not in ('PIECE', 'PAIR', 'SET') or "donation_clothing_items"."quantity" = trunc("donation_clothing_items"."quantity")),
	CONSTRAINT "donation_clothing_items_sort_order_check" CHECK ("donation_clothing_items"."sort_order" > 0)
);
--> statement-breakpoint
CREATE TABLE "donation_puja_details" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donation_id" uuid NOT NULL,
	"material_type" varchar NOT NULL,
	"material_name" varchar NOT NULL,
	"quantity" numeric(12, 3) NOT NULL,
	"unit" varchar NOT NULL,
	"condition" varchar NOT NULL,
	"freshness" varchar,
	"usable_until" timestamp with time zone,
	"special_handling" text,
	"restrictions" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_puja_details_donation_id_unique" UNIQUE("donation_id"),
	CONSTRAINT "donation_puja_details_quantity_check" CHECK ("donation_puja_details"."quantity" > 0),
	CONSTRAINT "donation_puja_details_unit_canonical_check" CHECK ("donation_puja_details"."unit" ~ '^[A-Z][A-Z0-9_]*$'),
	CONSTRAINT "donation_puja_details_count_unit_whole_check" CHECK ("donation_puja_details"."unit" not in ('PIECE', 'PAIR', 'SET') or "donation_puja_details"."quantity" = trunc("donation_puja_details"."quantity"))
);
--> statement-breakpoint
CREATE TABLE "donation_upload_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donor_organization_id" uuid NOT NULL,
	"uploaded_by_user_id" uuid NOT NULL,
	"provider" varchar DEFAULT 'CLOUDINARY' NOT NULL,
	"public_id" varchar NOT NULL,
	"secure_url" text NOT NULL,
	"file_format" varchar NOT NULL,
	"file_size_bytes" bigint NOT NULL,
	"status" "donation_upload_asset_status" DEFAULT 'TEMPORARY' NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_upload_assets_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "donation_upload_assets_file_size_check" CHECK ("donation_upload_assets"."file_size_bytes" > 0),
	CONSTRAINT "donation_upload_assets_file_format_check" CHECK ("donation_upload_assets"."file_format" in ('jpg', 'png', 'webp'))
);
--> statement-breakpoint
CREATE TABLE "donation_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donation_id" uuid NOT NULL,
	"upload_asset_id" uuid NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_photos_upload_asset_id_unique" UNIQUE("upload_asset_id"),
	CONSTRAINT "donation_photos_donation_id_sort_order_unique" UNIQUE("donation_id","sort_order"),
	CONSTRAINT "donation_photos_sort_order_check" CHECK ("donation_photos"."sort_order" in (1, 2))
);
--> statement-breakpoint
CREATE TABLE "donation_catalog_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" "donation_category" NOT NULL,
	"field_key" varchar NOT NULL,
	"value" varchar NOT NULL,
	"label" varchar NOT NULL,
	"parent_option_id" uuid,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"quantity_precision" smallint,
	"requires_size" boolean,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_catalog_options_category_field_key_value_unique" UNIQUE("category","field_key","value"),
	CONSTRAINT "donation_catalog_options_quantity_precision_check" CHECK ("donation_catalog_options"."quantity_precision" is null or "donation_catalog_options"."quantity_precision" between 0 and 3),
	CONSTRAINT "donation_catalog_options_requires_size_check" CHECK ("donation_catalog_options"."requires_size" is null or "donation_catalog_options"."category" = 'CLOTHING'),
	CONSTRAINT "donation_catalog_options_unit_precision_check" CHECK ("donation_catalog_options"."field_key" <> 'unit' or "donation_catalog_options"."quantity_precision" is not null),
	CONSTRAINT "donation_catalog_options_unit_value_check" CHECK ("donation_catalog_options"."field_key" <> 'unit' or "donation_catalog_options"."value" ~ '^[A-Z][A-Z0-9_]*$')
);
--> statement-breakpoint
CREATE TABLE "organization_receiving_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"category" "donation_category" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_receiving_categories_org_category_unique" UNIQUE("organization_id","category")
);
--> statement-breakpoint
CREATE TABLE "donation_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donation_id" uuid NOT NULL,
	"receiver_organization_id" uuid NOT NULL,
	"receiver_location_id" uuid NOT NULL,
	"requested_by_user_id" uuid NOT NULL,
	"status" "donation_request_status" DEFAULT 'PENDING' NOT NULL,
	"message" text,
	"coordination_deadline_at" timestamp with time zone,
	"coordination_confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_requests_id_donation_id_unique" UNIQUE("id","donation_id"),
	CONSTRAINT "donation_requests_coordination_deadline_check" CHECK (
        "donation_requests"."status" <> 'COORDINATION_PENDING'
        or "donation_requests"."coordination_deadline_at" is not null
      ),
	CONSTRAINT "donation_requests_coordination_confirmed_check" CHECK (
        "donation_requests"."status" <> 'COORDINATED'
        or "donation_requests"."coordination_confirmed_at" is not null
      )
);
--> statement-breakpoint
CREATE TABLE "donation_dropoffs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donation_id" uuid NOT NULL,
	"collection_center_organization_id" uuid NOT NULL,
	"collection_center_location_id" uuid NOT NULL,
	"status" "donation_dropoff_status" DEFAULT 'AWAITING_DROPOFF' NOT NULL,
	"arrived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_dropoffs_donation_id_unique" UNIQUE("donation_id"),
	CONSTRAINT "donation_dropoffs_id_donation_id_unique" UNIQUE("id","donation_id"),
	CONSTRAINT "donation_dropoffs_arrived_at_check" CHECK (
        "donation_dropoffs"."status" not in ('PENDING_VERIFICATION', 'VERIFIED')
        or "donation_dropoffs"."arrived_at" is not null
      )
);
--> statement-breakpoint
CREATE TABLE "donation_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donation_id" uuid NOT NULL,
	"donation_request_id" uuid,
	"donation_dropoff_id" uuid,
	"verified_by_user_id" uuid NOT NULL,
	"outcome" "donation_verification_outcome" NOT NULL,
	"verification_notes" text,
	"verified_at" timestamp with time zone NOT NULL,
	"finalized_at" timestamp with time zone,
	"receiver_address_snapshot" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_verifications_donation_id_unique" UNIQUE("donation_id"),
	CONSTRAINT "donation_verifications_one_source_check" CHECK (num_nonnulls("donation_verifications"."donation_request_id", "donation_verifications"."donation_dropoff_id") = 1),
	CONSTRAINT "donation_verifications_finalized_snapshot_check" CHECK ("donation_verifications"."finalized_at" is null or "donation_verifications"."receiver_address_snapshot" is not null)
);
--> statement-breakpoint
CREATE TABLE "donation_verification_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"verification_id" uuid NOT NULL,
	"donation_food_detail_id" uuid,
	"donation_clothing_item_id" uuid,
	"donation_puja_detail_id" uuid,
	"declared_quantity" numeric(12, 3) NOT NULL,
	"accepted_quantity" numeric(12, 3) NOT NULL,
	"unit" varchar NOT NULL,
	"condition" varchar,
	"rejection_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_verification_items_one_target_check" CHECK (num_nonnulls("donation_verification_items"."donation_food_detail_id", "donation_verification_items"."donation_clothing_item_id", "donation_verification_items"."donation_puja_detail_id") = 1),
	CONSTRAINT "donation_verification_items_declared_quantity_check" CHECK ("donation_verification_items"."declared_quantity" > 0),
	CONSTRAINT "donation_verification_items_accepted_quantity_check" CHECK ("donation_verification_items"."accepted_quantity" >= 0 and "donation_verification_items"."accepted_quantity" <= "donation_verification_items"."declared_quantity"),
	CONSTRAINT "donation_verification_items_count_unit_whole_check" CHECK ("donation_verification_items"."unit" not in ('PIECE', 'PAIR', 'SET') or "donation_verification_items"."accepted_quantity" = trunc("donation_verification_items"."accepted_quantity")),
	CONSTRAINT "donation_verification_items_rejection_reason_check" CHECK (
        "donation_verification_items"."accepted_quantity" = "donation_verification_items"."declared_quantity"
        or "donation_verification_items"."rejection_reason" is not null
      )
);
--> statement-breakpoint
CREATE TABLE "donation_certificates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donation_id" uuid NOT NULL,
	"certificate_number" varchar NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_certificates_donation_id_unique" UNIQUE("donation_id"),
	CONSTRAINT "donation_certificates_certificate_number_unique" UNIQUE("certificate_number"),
	CONSTRAINT "donation_certificates_number_format_check" CHECK ("donation_certificates"."certificate_number" ~ '^RG-CERT-[0-9]{4}-[0-9]{6,}$')
);
--> statement-breakpoint
CREATE TABLE "donation_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donation_id" uuid NOT NULL,
	"event_type" "donation_event_type" NOT NULL,
	"actor_user_id" uuid,
	"actor_organization_id" uuid,
	"from_status" "donation_status",
	"to_status" "donation_status",
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization_locations" ADD COLUMN "landmark" varchar;--> statement-breakpoint
ALTER TABLE "organization_locations" ADD COLUMN "contact_name" varchar;--> statement-breakpoint
ALTER TABLE "organization_locations" ADD COLUMN "contact_phone" varchar;--> statement-breakpoint
ALTER TABLE "organization_locations" ADD CONSTRAINT "organization_locations_id_organization_id_unique" UNIQUE("id","organization_id");--> statement-breakpoint
ALTER TABLE "donations" ADD CONSTRAINT "donations_donor_organization_id_organizations_id_fk" FOREIGN KEY ("donor_organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donations" ADD CONSTRAINT "donations_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donations" ADD CONSTRAINT "donations_receiver_organization_id_organizations_id_fk" FOREIGN KEY ("receiver_organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donations" ADD CONSTRAINT "donations_donor_location_id_organization_locations_id_fk" FOREIGN KEY ("donor_location_id") REFERENCES "public"."organization_locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donations" ADD CONSTRAINT "donations_donor_location_owner_fk" FOREIGN KEY ("donor_location_id","donor_organization_id") REFERENCES "public"."organization_locations"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_food_details" ADD CONSTRAINT "donation_food_details_donation_id_donations_id_fk" FOREIGN KEY ("donation_id") REFERENCES "public"."donations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_clothing_items" ADD CONSTRAINT "donation_clothing_items_donation_id_donations_id_fk" FOREIGN KEY ("donation_id") REFERENCES "public"."donations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_puja_details" ADD CONSTRAINT "donation_puja_details_donation_id_donations_id_fk" FOREIGN KEY ("donation_id") REFERENCES "public"."donations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_upload_assets" ADD CONSTRAINT "donation_upload_assets_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_upload_assets" ADD CONSTRAINT "donation_upload_assets_donor_organization_fk" FOREIGN KEY ("donor_organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_photos" ADD CONSTRAINT "donation_photos_donation_id_donations_id_fk" FOREIGN KEY ("donation_id") REFERENCES "public"."donations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_photos" ADD CONSTRAINT "donation_photos_upload_asset_id_donation_upload_assets_id_fk" FOREIGN KEY ("upload_asset_id") REFERENCES "public"."donation_upload_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_catalog_options" ADD CONSTRAINT "donation_catalog_options_parent_option_fk" FOREIGN KEY ("parent_option_id") REFERENCES "public"."donation_catalog_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_receiving_categories" ADD CONSTRAINT "organization_receiving_categories_organization_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_requests" ADD CONSTRAINT "donation_requests_donation_id_donations_id_fk" FOREIGN KEY ("donation_id") REFERENCES "public"."donations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_requests" ADD CONSTRAINT "donation_requests_receiver_organization_id_organizations_id_fk" FOREIGN KEY ("receiver_organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_requests" ADD CONSTRAINT "donation_requests_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_requests" ADD CONSTRAINT "donation_requests_receiver_location_fk" FOREIGN KEY ("receiver_location_id") REFERENCES "public"."organization_locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_requests" ADD CONSTRAINT "donation_requests_receiver_location_owner_fk" FOREIGN KEY ("receiver_location_id","receiver_organization_id") REFERENCES "public"."organization_locations"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_dropoffs" ADD CONSTRAINT "donation_dropoffs_donation_id_donations_id_fk" FOREIGN KEY ("donation_id") REFERENCES "public"."donations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_dropoffs" ADD CONSTRAINT "donation_dropoffs_donation_receiver_fk" FOREIGN KEY ("donation_id","collection_center_organization_id") REFERENCES "public"."donations"("id","receiver_organization_id") ON DELETE restrict ON UPDATE no action DEFERRABLE INITIALLY IMMEDIATE;--> statement-breakpoint
ALTER TABLE "donation_dropoffs" ADD CONSTRAINT "donation_dropoffs_center_organization_fk" FOREIGN KEY ("collection_center_organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_dropoffs" ADD CONSTRAINT "donation_dropoffs_center_location_fk" FOREIGN KEY ("collection_center_location_id") REFERENCES "public"."organization_locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_dropoffs" ADD CONSTRAINT "donation_dropoffs_center_location_owner_fk" FOREIGN KEY ("collection_center_location_id","collection_center_organization_id") REFERENCES "public"."organization_locations"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_verifications" ADD CONSTRAINT "donation_verifications_donation_id_donations_id_fk" FOREIGN KEY ("donation_id") REFERENCES "public"."donations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_verifications" ADD CONSTRAINT "donation_verifications_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_verifications" ADD CONSTRAINT "donation_verifications_request_fk" FOREIGN KEY ("donation_request_id") REFERENCES "public"."donation_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_verifications" ADD CONSTRAINT "donation_verifications_request_donation_fk" FOREIGN KEY ("donation_request_id","donation_id") REFERENCES "public"."donation_requests"("id","donation_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_verifications" ADD CONSTRAINT "donation_verifications_dropoff_fk" FOREIGN KEY ("donation_dropoff_id") REFERENCES "public"."donation_dropoffs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_verifications" ADD CONSTRAINT "donation_verifications_dropoff_donation_fk" FOREIGN KEY ("donation_dropoff_id","donation_id") REFERENCES "public"."donation_dropoffs"("id","donation_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_verification_items" ADD CONSTRAINT "donation_verification_items_verification_fk" FOREIGN KEY ("verification_id") REFERENCES "public"."donation_verifications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_verification_items" ADD CONSTRAINT "donation_verification_items_food_detail_fk" FOREIGN KEY ("donation_food_detail_id") REFERENCES "public"."donation_food_details"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_verification_items" ADD CONSTRAINT "donation_verification_items_clothing_item_fk" FOREIGN KEY ("donation_clothing_item_id") REFERENCES "public"."donation_clothing_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_verification_items" ADD CONSTRAINT "donation_verification_items_puja_detail_fk" FOREIGN KEY ("donation_puja_detail_id") REFERENCES "public"."donation_puja_details"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_certificates" ADD CONSTRAINT "donation_certificates_donation_id_donations_id_fk" FOREIGN KEY ("donation_id") REFERENCES "public"."donations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_events" ADD CONSTRAINT "donation_events_donation_id_donations_id_fk" FOREIGN KEY ("donation_id") REFERENCES "public"."donations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_events" ADD CONSTRAINT "donation_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_events" ADD CONSTRAINT "donation_events_actor_organization_id_organizations_id_fk" FOREIGN KEY ("actor_organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "donations_donor_organization_id_created_at_id_idx" ON "donations" USING btree ("donor_organization_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "donations_receiver_organization_id_idx" ON "donations" USING btree ("receiver_organization_id");--> statement-breakpoint
CREATE INDEX "donations_status_availability_state_available_until_idx" ON "donations" USING btree ("status","availability_state","available_until");--> statement-breakpoint
CREATE INDEX "donations_donor_location_gix" ON "donations" USING gist ("donor_location") WHERE "donations"."donor_location" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "donation_requests_one_active_per_receiver_uidx" ON "donation_requests" USING btree ("donation_id","receiver_organization_id") WHERE "donation_requests"."status" in ('PENDING', 'COORDINATION_PENDING', 'COORDINATED');--> statement-breakpoint
CREATE UNIQUE INDEX "donation_requests_one_coordination_pending_uidx" ON "donation_requests" USING btree ("donation_id") WHERE "donation_requests"."status" = 'COORDINATION_PENDING';--> statement-breakpoint
CREATE UNIQUE INDEX "donation_requests_one_accepted_receiver_uidx" ON "donation_requests" USING btree ("donation_id") WHERE "donation_requests"."status" in ('COORDINATION_PENDING', 'COORDINATED');--> statement-breakpoint
CREATE INDEX "donation_requests_donation_id_created_at_idx" ON "donation_requests" USING btree ("donation_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "donation_requests_receiver_status_created_at_idx" ON "donation_requests" USING btree ("receiver_organization_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "donation_dropoffs_center_status_created_at_idx" ON "donation_dropoffs" USING btree ("collection_center_organization_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "donation_verification_items_food_detail_uidx" ON "donation_verification_items" USING btree ("donation_food_detail_id") WHERE "donation_verification_items"."donation_food_detail_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "donation_verification_items_clothing_item_uidx" ON "donation_verification_items" USING btree ("donation_clothing_item_id") WHERE "donation_verification_items"."donation_clothing_item_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "donation_verification_items_puja_detail_uidx" ON "donation_verification_items" USING btree ("donation_puja_detail_id") WHERE "donation_verification_items"."donation_puja_detail_id" is not null;--> statement-breakpoint
CREATE INDEX "donation_events_donation_id_created_at_id_idx" ON "donation_events" USING btree ("donation_id","created_at","id");--> statement-breakpoint
-- Hand-written from here: Drizzle cannot express data backfills or triggers.
INSERT INTO "organization_receiving_categories" ("organization_id", "category")
SELECT o."id", c."category"
FROM "organizations" o
CROSS JOIN unnest(enum_range(NULL::"donation_category")) AS c("category")
WHERE o."capability" = 'RECEIVE'
ON CONFLICT ("organization_id", "category") DO NOTHING;--> statement-breakpoint
CREATE FUNCTION "add_default_receiving_categories"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "organization_receiving_categories" ("organization_id", "category")
  SELECT NEW."id", unnest(enum_range(NULL::"donation_category"))
  ON CONFLICT ("organization_id", "category") DO NOTHING;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "organizations_add_receiving_categories"
AFTER INSERT OR UPDATE OF "capability" ON "organizations"
FOR EACH ROW WHEN (NEW."capability" = 'RECEIVE')
EXECUTE FUNCTION "add_default_receiving_categories"();--> statement-breakpoint
CREATE FUNCTION "assert_donation_detail_category"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "donations"
  WHERE "id" = NEW."donation_id" AND "category"::text = TG_ARGV[0]
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'donation % is not a % donation', NEW."donation_id", TG_ARGV[0]
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_category_check';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_food_details_category"
BEFORE INSERT OR UPDATE OF "donation_id" ON "donation_food_details"
FOR EACH ROW EXECUTE FUNCTION "assert_donation_detail_category"('FOOD');--> statement-breakpoint
CREATE TRIGGER "donation_clothing_items_category"
BEFORE INSERT OR UPDATE OF "donation_id" ON "donation_clothing_items"
FOR EACH ROW EXECUTE FUNCTION "assert_donation_detail_category"('CLOTHING');--> statement-breakpoint
CREATE TRIGGER "donation_puja_details_category"
BEFORE INSERT OR UPDATE OF "donation_id" ON "donation_puja_details"
FOR EACH ROW EXECUTE FUNCTION "assert_donation_detail_category"('PUJA');--> statement-breakpoint
CREATE FUNCTION "block_donation_category_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "donation_food_details" WHERE "donation_id" = OLD."id")
    OR EXISTS (SELECT 1 FROM "donation_clothing_items" WHERE "donation_id" = OLD."id")
    OR EXISTS (SELECT 1 FROM "donation_puja_details" WHERE "donation_id" = OLD."id")
  THEN
    RAISE EXCEPTION 'donation % already has category details', OLD."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donations_category_change_check';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donations_block_category_change"
BEFORE UPDATE OF "category" ON "donations"
FOR EACH ROW WHEN (OLD."category" IS DISTINCT FROM NEW."category")
EXECUTE FUNCTION "block_donation_category_change"();--> statement-breakpoint
-- Every verification line must describe its source row. Checked when a line is
-- written and again at finalization, since the source may change in between.
CREATE FUNCTION "assert_verification_item_target"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source record;
  decimals smallint;
BEGIN
  -- Zero or several targets is reported by the one_target CHECK constraint.
  IF num_nonnulls(NEW."donation_food_detail_id", NEW."donation_clothing_item_id", NEW."donation_puja_detail_id") <> 1 THEN
    RETURN NEW;
  END IF;

  SELECT "donation_id", "unit", "quantity" INTO source FROM (
    SELECT "donation_id", "unit", "quantity" FROM "donation_food_details" WHERE "id" = NEW."donation_food_detail_id"
    UNION ALL
    SELECT "donation_id", "unit", "quantity" FROM "donation_clothing_items" WHERE "id" = NEW."donation_clothing_item_id"
    UNION ALL
    SELECT "donation_id", "unit", "quantity" FROM "donation_puja_details" WHERE "id" = NEW."donation_puja_detail_id"
  ) AS target;

  IF source."donation_id" IS DISTINCT FROM (SELECT "donation_id" FROM "donation_verifications" WHERE "id" = NEW."verification_id") THEN
    RAISE EXCEPTION 'verification item belongs to another donation'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verification_items_target_check';
  END IF;
  IF source."unit" <> NEW."unit" THEN
    RAISE EXCEPTION 'verification item unit % does not match source unit %', NEW."unit", source."unit"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verification_items_unit_match_check';
  END IF;
  IF source."quantity" <> NEW."declared_quantity" THEN
    RAISE EXCEPTION 'declared quantity % does not match source quantity %', NEW."declared_quantity", source."quantity"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verification_items_declared_match_check';
  END IF;

  -- The option may be inactive by now, but the source still references it.
  SELECT o."quantity_precision" INTO decimals
  FROM "donations" d
  JOIN "donation_catalog_options" o ON o."category" = d."category" AND o."field_key" = 'unit' AND o."value" = NEW."unit"
  WHERE d."id" = source."donation_id";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unit % is not in the catalog', NEW."unit"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verification_items_unit_catalog_check';
  END IF;
  -- Count units are covered by the whole-number CHECK.
  IF NEW."unit" NOT IN ('PIECE', 'PAIR', 'SET') AND NEW."accepted_quantity" <> round(NEW."accepted_quantity", decimals) THEN
    RAISE EXCEPTION 'accepted quantity % has more than % decimals', NEW."accepted_quantity", decimals
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verification_items_quantity_precision_check';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_verification_items_target"
BEFORE INSERT OR UPDATE ON "donation_verification_items"
FOR EACH ROW EXECUTE FUNCTION "assert_verification_item_target"();--> statement-breakpoint
-- Lines may be written only while the parent is unfinalized. An unfinalized
-- verification is never committed, so only its creating transaction sees one.
CREATE FUNCTION "assert_verification_open"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "donation_verifications" WHERE "id" = OLD."verification_id" AND "finalized_at" IS NULL) THEN
      RAISE EXCEPTION 'lines of a finalized verification are immutable'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verification_items_immutable_check';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "donation_verifications" WHERE "id" = NEW."verification_id" AND "finalized_at" IS NULL) THEN
    RAISE EXCEPTION 'lines of a finalized verification are immutable'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verification_items_immutable_check';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_verification_items_immutable"
BEFORE INSERT OR UPDATE OR DELETE ON "donation_verification_items"
FOR EACH ROW EXECUTE FUNCTION "assert_verification_open"();--> statement-breakpoint
CREATE FUNCTION "reject_verification_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'a finalized verification is immutable'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_immutable_check';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_verifications_immutable"
BEFORE UPDATE OR DELETE ON "donation_verifications"
FOR EACH ROW WHEN (OLD."finalized_at" IS NOT NULL)
EXECUTE FUNCTION "reject_verification_change"();--> statement-breakpoint
-- The donation lock conflicts with the FOR SHARE taken by detail writers, so a
-- verification and a detail change on the same donation cannot miss each other.
CREATE FUNCTION "start_donation_verification"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."finalized_at" IS NOT NULL THEN
    RAISE EXCEPTION 'insert the verification first, then its lines, then finalize it'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_insert_open_check';
  END IF;
  PERFORM 1 FROM "donations" WHERE "id" = NEW."donation_id" FOR NO KEY UPDATE;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_verifications_start"
BEFORE INSERT ON "donation_verifications"
FOR EACH ROW EXECUTE FUNCTION "start_donation_verification"();--> statement-breakpoint
CREATE FUNCTION "finalize_donation_verification"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  line_count bigint;
  total_accepted numeric;
  all_accepted boolean;
  donation_receiver uuid;
  handover "donation_handover_method";
  request_status "donation_request_status";
  dropoff_status "donation_dropoff_status";
  receiver_id uuid;
  location_id uuid;
  receiver_type "organization_type";
BEGIN
  -- Again, in case donation_id was changed while the row was open.
  SELECT "receiver_organization_id", "handover_method" INTO donation_receiver, handover
  FROM "donations" WHERE "id" = NEW."donation_id" FOR NO KEY UPDATE;

  -- FOR SHARE: the status and receiver read here cannot change before COMMIT.
  IF NEW."donation_request_id" IS NOT NULL THEN
    SELECT "status", "receiver_organization_id", "receiver_location_id"
    INTO request_status, receiver_id, location_id
    FROM "donation_requests" WHERE "id" = NEW."donation_request_id" FOR SHARE;
    IF request_status IS DISTINCT FROM 'COORDINATED' THEN
      RAISE EXCEPTION 'only a COORDINATED request can be verified, not %', request_status
        USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_request_coordinated_check';
    END IF;
  ELSE
    SELECT "status", "collection_center_organization_id", "collection_center_location_id"
    INTO dropoff_status, receiver_id, location_id
    FROM "donation_dropoffs" WHERE "id" = NEW."donation_dropoff_id" FOR SHARE;
    IF dropoff_status = 'CANCELLED' THEN
      RAISE EXCEPTION 'a cancelled drop-off cannot be verified'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_dropoff_cancelled_check';
    END IF;
    IF dropoff_status IS DISTINCT FROM 'PENDING_VERIFICATION' THEN
      RAISE EXCEPTION 'only a PENDING_VERIFICATION drop-off can be verified, not %', dropoff_status
        USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_dropoff_pending_verification_check';
    END IF;
  END IF;

  IF handover <> (CASE WHEN NEW."donation_request_id" IS NOT NULL THEN 'HOME_PICKUP' ELSE 'COLLECTION_CENTER_DROPOFF' END)::"donation_handover_method" THEN
    RAISE EXCEPTION 'handover method % does not allow this kind of verification', handover
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_handover_method_check';
  END IF;

  IF donation_receiver IS NULL OR donation_receiver IS DISTINCT FROM receiver_id THEN
    RAISE EXCEPTION 'donation receiver does not match the verified request or drop-off'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_receiver_match_check';
  END IF;

  -- Organization before location, the order location edits lock them in.
  -- HOME_PICKUP receivers are NGO, SHELTER or COMMUNITY_KITCHEN. Drop-off
  -- receivers are COLLECTION_CENTER. Type cannot change before COMMIT.
  SELECT "type" INTO receiver_type
  FROM "organizations" WHERE "id" = receiver_id FOR SHARE;
  IF (handover = 'HOME_PICKUP' AND receiver_type NOT IN ('NGO', 'SHELTER', 'COMMUNITY_KITCHEN'))
    OR (handover = 'COLLECTION_CENTER_DROPOFF' AND receiver_type IS DISTINCT FROM 'COLLECTION_CENTER')
  THEN
    RAISE EXCEPTION 'organization type % cannot receive a % donation', receiver_type, handover
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_receiver_type_check';
  END IF;
  SELECT jsonb_build_object(
    'addressLine1', "address_line1",
    'addressLine2', "address_line2",
    'landmark', "landmark",
    'contactName', "contact_name",
    'contactPhone', "contact_phone",
    'city', "city",
    'state', "state",
    'postalCode', "postal_code",
    'country', "country",
    'latitude', ST_Y("location"::geometry),
    'longitude', ST_X("location"::geometry)
  ) INTO NEW."receiver_address_snapshot"
  FROM "organization_locations" WHERE "id" = location_id FOR SHARE;

  SELECT count(*), sum("accepted_quantity"), bool_and("accepted_quantity" = "declared_quantity")
  INTO line_count, total_accepted, all_accepted
  FROM "donation_verification_items" WHERE "verification_id" = NEW."id";

  IF line_count = 0 THEN
    RAISE EXCEPTION 'a verification needs at least one line'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_items_required_check';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "donation_verification_items" i
    LEFT JOIN "donation_food_details" f ON f."id" = i."donation_food_detail_id"
    LEFT JOIN "donation_clothing_items" c ON c."id" = i."donation_clothing_item_id"
    LEFT JOIN "donation_puja_details" p ON p."id" = i."donation_puja_detail_id"
    WHERE i."verification_id" = NEW."id"
      AND (
        coalesce(f."donation_id", c."donation_id", p."donation_id") <> NEW."donation_id"
        OR coalesce(f."unit", c."unit", p."unit") <> i."unit"
        OR coalesce(f."quantity", c."quantity", p."quantity") <> i."declared_quantity"
      )
  ) THEN
    RAISE EXCEPTION 'a verification line no longer matches its source row'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_source_match_check';
  END IF;

  -- One line per food or puja detail and per clothing item.
  IF EXISTS (
    SELECT "id" FROM "donation_food_details" WHERE "donation_id" = NEW."donation_id"
    UNION ALL
    SELECT "id" FROM "donation_clothing_items" WHERE "donation_id" = NEW."donation_id"
    UNION ALL
    SELECT "id" FROM "donation_puja_details" WHERE "donation_id" = NEW."donation_id"
    EXCEPT
    SELECT coalesce("donation_food_detail_id", "donation_clothing_item_id", "donation_puja_detail_id")
    FROM "donation_verification_items" WHERE "verification_id" = NEW."id"
  ) THEN
    RAISE EXCEPTION 'every donated item needs a verification line'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_all_sources_listed_check';
  END IF;

  IF (NEW."outcome" = 'FULLY_ACCEPTED' AND NOT all_accepted)
    OR (NEW."outcome" = 'PARTIALLY_ACCEPTED' AND (total_accepted = 0 OR all_accepted))
    OR (NEW."outcome" = 'REJECTED' AND total_accepted <> 0)
  THEN
    RAISE EXCEPTION 'outcome % does not agree with the accepted quantities', NEW."outcome"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_outcome_check';
  END IF;

  NEW."finalized_at" := now();
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_verifications_finalize"
BEFORE UPDATE ON "donation_verifications"
FOR EACH ROW WHEN (OLD."finalized_at" IS NULL AND NEW."finalized_at" IS NOT NULL)
EXECUTE FUNCTION "finalize_donation_verification"();--> statement-breakpoint
CREATE FUNCTION "donation_status_for_outcome"("outcome" "donation_verification_outcome")
RETURNS "donation_status" LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE "outcome"
    WHEN 'FULLY_ACCEPTED' THEN 'COMPLETED'
    WHEN 'PARTIALLY_ACCEPTED' THEN 'PARTIALLY_ACCEPTED'
    WHEN 'REJECTED' THEN 'REJECTED'
  END::"donation_status"
$$;--> statement-breakpoint
-- Deferred to COMMIT: the whole verification must happen in one transaction,
-- which must also move the donation to the matching status. A drop-off
-- verification must also leave that drop-off VERIFIED. It fires on UPDATE
-- too, so changing the id of an open row cannot slip past it.
CREATE FUNCTION "assert_verification_finalized"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  verification record;
BEGIN
  SELECT v."finalized_at", v."outcome", v."donation_dropoff_id", d."status",
         o."status" AS dropoff_status
  INTO verification
  FROM "donation_verifications" v
  JOIN "donations" d ON d."id" = v."donation_id"
  LEFT JOIN "donation_dropoffs" o ON o."id" = v."donation_dropoff_id"
  WHERE v."id" = NEW."id";
  -- Deleted again before COMMIT.
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF verification."finalized_at" IS NULL THEN
    RAISE EXCEPTION 'verification % was not finalized', NEW."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_must_be_finalized_check';
  END IF;
  IF verification."status" <> "donation_status_for_outcome"(verification."outcome") THEN
    RAISE EXCEPTION 'donation status % does not match verification outcome %', verification."status", verification."outcome"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_status_match_check';
  END IF;
  IF verification."donation_dropoff_id" IS NOT NULL
    AND verification."dropoff_status" IS DISTINCT FROM 'VERIFIED'
  THEN
    RAISE EXCEPTION 'drop-off % must be VERIFIED when its verification commits', verification."donation_dropoff_id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_verifications_dropoff_verified_check';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "donation_verifications_must_be_finalized"
AFTER INSERT OR UPDATE ON "donation_verifications"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "assert_verification_finalized"();--> statement-breakpoint
-- After finalization, detail rows cannot be added, changed or removed.
CREATE FUNCTION "protect_verified_donation_details"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_donation_id uuid;
  new_donation_id uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_donation_id := OLD."donation_id";
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_donation_id := NEW."donation_id";
  END IF;

  PERFORM 1 FROM "donations" WHERE "id" IN (old_donation_id, new_donation_id) ORDER BY "id" FOR SHARE;
  IF EXISTS (
    SELECT 1 FROM "donation_verifications"
    WHERE "donation_id" IN (old_donation_id, new_donation_id) AND "finalized_at" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'details of a verified donation cannot be added, changed or removed'
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_verified_check';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_food_details_verified"
BEFORE INSERT OR UPDATE OR DELETE ON "donation_food_details"
FOR EACH ROW EXECUTE FUNCTION "protect_verified_donation_details"();--> statement-breakpoint
CREATE TRIGGER "donation_clothing_items_verified"
BEFORE INSERT OR UPDATE OR DELETE ON "donation_clothing_items"
FOR EACH ROW EXECUTE FUNCTION "protect_verified_donation_details"();--> statement-breakpoint
CREATE TRIGGER "donation_puja_details_verified"
BEFORE INSERT OR UPDATE OR DELETE ON "donation_puja_details"
FOR EACH ROW EXECUTE FUNCTION "protect_verified_donation_details"();--> statement-breakpoint
-- COMPLETED, PARTIALLY_ACCEPTED and REJECTED can only be set once a matching
-- verification is finalized. After that only operational columns may change;
-- comparing everything else also locks columns added later.
CREATE FUNCTION "protect_verified_donation"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  operational constant text[] := ARRAY['status', 'availability_state', 'updated_at'];
  verified_outcome "donation_verification_outcome";
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT "outcome" INTO verified_outcome FROM "donation_verifications"
    WHERE "donation_id" = OLD."id" AND "finalized_at" IS NOT NULL;
  END IF;
  IF verified_outcome IS NULL THEN
    IF NEW."status" IN ('COMPLETED', 'PARTIALLY_ACCEPTED', 'REJECTED')
      AND (TG_OP = 'INSERT' OR NEW."status" IS DISTINCT FROM OLD."status")
    THEN
      RAISE EXCEPTION 'donation % cannot be % without a finalized verification', NEW."id", NEW."status"
        USING ERRCODE = 'check_violation', CONSTRAINT = 'donations_status_requires_verification_check';
    END IF;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - operational IS DISTINCT FROM to_jsonb(OLD) - operational THEN
    RAISE EXCEPTION 'donation % is verified and locked', OLD."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donations_verified_lock_check';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status"
    AND NEW."status" <> "donation_status_for_outcome"(verified_outcome)
  THEN
    RAISE EXCEPTION 'donation % was verified as %, status cannot become %', OLD."id", verified_outcome, NEW."status"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donations_verified_status_check';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donations_verified_lock"
BEFORE INSERT OR UPDATE ON "donations"
FOR EACH ROW EXECUTE FUNCTION "protect_verified_donation"();--> statement-breakpoint
-- Who received a verified donation, where, and through which request or
-- drop-off is part of the verification. No donation lock is needed: the update
-- holds the row lock that finalization waits for, and taking one here would
-- deadlock a status change against a finalizing verification.
CREATE FUNCTION "reject_verified_source_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "donation_verifications"
    WHERE ("donation_request_id" = OLD."id" OR "donation_dropoff_id" = OLD."id")
      AND "finalized_at" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'the % of a verified donation cannot change', TG_ARGV[0]
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_verified_' || TG_ARGV[0] || '_check';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_requests_verified_receiver"
BEFORE UPDATE OF "donation_id", "receiver_organization_id", "receiver_location_id" ON "donation_requests"
FOR EACH ROW WHEN (
  OLD."donation_id" IS DISTINCT FROM NEW."donation_id"
  OR OLD."receiver_organization_id" IS DISTINCT FROM NEW."receiver_organization_id"
  OR OLD."receiver_location_id" IS DISTINCT FROM NEW."receiver_location_id"
)
EXECUTE FUNCTION "reject_verified_source_change"('receiver');--> statement-breakpoint
CREATE TRIGGER "donation_dropoffs_verified_receiver"
BEFORE UPDATE OF "donation_id", "collection_center_organization_id", "collection_center_location_id" ON "donation_dropoffs"
FOR EACH ROW WHEN (
  OLD."donation_id" IS DISTINCT FROM NEW."donation_id"
  OR OLD."collection_center_organization_id" IS DISTINCT FROM NEW."collection_center_organization_id"
  OR OLD."collection_center_location_id" IS DISTINCT FROM NEW."collection_center_location_id"
)
EXECUTE FUNCTION "reject_verified_source_change"('receiver');--> statement-breakpoint
-- A verified request was COORDINATED at finalization and stays so.
CREATE TRIGGER "donation_requests_verified_status"
BEFORE UPDATE OF "status" ON "donation_requests"
FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status")
EXECUTE FUNCTION "reject_verified_source_change"('status');--> statement-breakpoint
-- A verified drop-off may still be marked VERIFIED, and nothing else.
CREATE TRIGGER "donation_dropoffs_verified_status"
BEFORE UPDATE OF "status" ON "donation_dropoffs"
FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status" AND NEW."status" <> 'VERIFIED')
EXECUTE FUNCTION "reject_verified_source_change"('status');--> statement-breakpoint
-- VERIFIED is allowed only after this drop-off's verification is finalized.
-- The same transaction can finalize first, then mark the drop-off VERIFIED.
CREATE FUNCTION "assert_dropoff_verified_requires_verification"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" = 'VERIFIED'
    AND (TG_OP = 'INSERT' OR NEW."status" IS DISTINCT FROM OLD."status")
    AND NOT EXISTS (
      SELECT 1 FROM "donation_verifications"
      WHERE "donation_dropoff_id" = NEW."id" AND "finalized_at" IS NOT NULL
    )
  THEN
    RAISE EXCEPTION 'drop-off % cannot become VERIFIED without a finalized verification', NEW."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_dropoffs_verified_requires_verification_check';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_dropoffs_verified_requires_verification"
BEFORE INSERT OR UPDATE OF "status" ON "donation_dropoffs"
FOR EACH ROW EXECUTE FUNCTION "assert_dropoff_verified_requires_verification"();--> statement-breakpoint
-- A finalized verification closes the donation to further requests. FOR SHARE
-- waits for an in-flight verification, which locks the donation first.
CREATE FUNCTION "reject_verified_donation_request"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."donation_id" IS NOT DISTINCT FROM OLD."donation_id" THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM "donations" WHERE "id" = NEW."donation_id" FOR SHARE;
  IF EXISTS (
    SELECT 1 FROM "donation_verifications"
    WHERE "donation_id" = NEW."donation_id" AND "finalized_at" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'donation % already has a finalized verification', NEW."donation_id"
      USING ERRCODE = 'check_violation',
            CONSTRAINT = CASE WHEN TG_OP = 'INSERT'
              THEN 'donation_requests_verified_insert_check'
              ELSE 'donation_requests_verified_update_check'
            END;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_requests_verified_insert"
BEFORE INSERT OR UPDATE OF "donation_id" ON "donation_requests"
FOR EACH ROW EXECUTE FUNCTION "reject_verified_donation_request"();--> statement-breakpoint
-- A donated unit must be an active catalog option of its category, and the
-- quantity must follow that option's precision.
CREATE FUNCTION "assert_donation_unit"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  decimals smallint;
BEGIN
  -- A unit deactivated later must not block unrelated edits.
  IF TG_OP = 'UPDATE' THEN
    IF NEW."unit" = OLD."unit" AND NEW."quantity" = OLD."quantity" THEN
      RETURN NEW;
    END IF;
  END IF;
  -- FOR SHARE: the option cannot change between this check and COMMIT.
  SELECT "quantity_precision" INTO decimals FROM "donation_catalog_options"
  WHERE "category" = TG_ARGV[0]::"donation_category" AND "field_key" = 'unit' AND "value" = NEW."unit" AND "is_active"
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unit % is not an active % unit', NEW."unit", TG_ARGV[0]
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_unit_catalog_check';
  END IF;
  -- Count units are covered by the whole-number CHECK.
  IF NEW."unit" NOT IN ('PIECE', 'PAIR', 'SET') AND NEW."quantity" <> round(NEW."quantity", decimals) THEN
    RAISE EXCEPTION '% takes at most % decimals, got %', NEW."unit", decimals, NEW."quantity"
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_quantity_precision_check';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_food_details_unit"
BEFORE INSERT OR UPDATE OF "quantity", "unit" ON "donation_food_details"
FOR EACH ROW EXECUTE FUNCTION "assert_donation_unit"('FOOD');--> statement-breakpoint
CREATE TRIGGER "donation_clothing_items_unit"
BEFORE INSERT OR UPDATE OF "quantity", "unit" ON "donation_clothing_items"
FOR EACH ROW EXECUTE FUNCTION "assert_donation_unit"('CLOTHING');--> statement-breakpoint
CREATE TRIGGER "donation_puja_details_unit"
BEFORE INSERT OR UPDATE OF "quantity", "unit" ON "donation_puja_details"
FOR EACH ROW EXECUTE FUNCTION "assert_donation_unit"('PUJA');--> statement-breakpoint
-- A unit in use keeps what donated quantities were validated against. Label,
-- ordering and is_active stay editable.
CREATE FUNCTION "protect_referenced_unit"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW."category", NEW."field_key", NEW."value", NEW."quantity_precision")
      IS NOT DISTINCT FROM ROW(OLD."category", OLD."field_key", OLD."value", OLD."quantity_precision")
    THEN
      RETURN NEW;
    END IF;
  END IF;
  IF (OLD."category" = 'FOOD' AND EXISTS (SELECT 1 FROM "donation_food_details" WHERE "unit" = OLD."value"))
    OR (OLD."category" = 'CLOTHING' AND EXISTS (SELECT 1 FROM "donation_clothing_items" WHERE "unit" = OLD."value"))
    OR (OLD."category" = 'PUJA' AND EXISTS (SELECT 1 FROM "donation_puja_details" WHERE "unit" = OLD."value"))
  THEN
    RAISE EXCEPTION '% unit % is used by donations', OLD."category", OLD."value"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_catalog_options_referenced_unit_check';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_catalog_options_referenced_unit"
BEFORE UPDATE OR DELETE ON "donation_catalog_options"
FOR EACH ROW WHEN (OLD."field_key" = 'unit')
EXECUTE FUNCTION "protect_referenced_unit"();--> statement-breakpoint
-- A certificate attests to a finalized verification that accepted something.
-- That verification is immutable, so checking at INSERT is enough.
CREATE FUNCTION "assert_certificate_eligible"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  verified_id uuid;
BEGIN
  SELECT "id" INTO verified_id FROM "donation_verifications"
  WHERE "donation_id" = NEW."donation_id" AND "finalized_at" IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'donation % has no finalized verification', NEW."donation_id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_certificates_verification_required_check';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "donation_verification_items" i WHERE i."verification_id" = verified_id AND i."accepted_quantity" > 0) THEN
    RAISE EXCEPTION 'donation % was rejected and gets no certificate', NEW."donation_id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_certificates_accepted_quantity_check';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_certificates_eligible"
BEFORE INSERT ON "donation_certificates"
FOR EACH ROW EXECUTE FUNCTION "assert_certificate_eligible"();--> statement-breakpoint
CREATE FUNCTION "reject_certificate_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'certificates are immutable'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'donation_certificates_immutable_check';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "donation_certificates_immutable"
BEFORE UPDATE OR DELETE ON "donation_certificates"
FOR EACH ROW EXECUTE FUNCTION "reject_certificate_change"();--> statement-breakpoint
CREATE TRIGGER "donation_certificates_no_truncate"
BEFORE TRUNCATE ON "donation_certificates"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_certificate_change"();