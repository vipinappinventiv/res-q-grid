CREATE EXTENSION IF NOT EXISTS postgis;--> statement-breakpoint
CREATE TYPE "public"."location_status" AS ENUM('ACTIVE', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."membership_role" AS ENUM('OWNER', 'ADMIN', 'MANAGER', 'OPERATOR', 'MEMBER');--> statement-breakpoint
CREATE TYPE "public"."membership_status" AS ENUM('ACTIVE', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."organization_capability" AS ENUM('DONATE', 'RECEIVE', 'TRANSPORT');--> statement-breakpoint
CREATE TYPE "public"."organization_status" AS ENUM('PENDING_VERIFICATION', 'ACTIVE', 'REJECTED', 'SUSPENDED');--> statement-breakpoint
CREATE TYPE "public"."organization_type" AS ENUM('HOUSEHOLD', 'RESTAURANT', 'HOTEL', 'GROCERY_STORE', 'FOOD_BUSINESS', 'EVENT_ORGANIZER', 'OTHER', 'NGO', 'SHELTER', 'COMMUNITY_KITCHEN', 'TRANSPORT_PROVIDER', 'COLLECTION_CENTER');--> statement-breakpoint
CREATE TYPE "public"."platform_role" AS ENUM('USER', 'SUPER_ADMIN');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('ACTIVE', 'SUSPENDED');--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"platform_role" "platform_role" DEFAULT 'USER' NOT NULL,
	"status" "user_status" DEFAULT 'ACTIVE' NOT NULL,
	"phone_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_phone_unique" UNIQUE("phone"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"type" "organization_type" NOT NULL,
	"capability" "organization_capability" NOT NULL,
	"status" "organization_status" NOT NULL,
	"registration_number" text,
	"created_by_user_id" uuid NOT NULL,
	"approved_at" timestamp with time zone,
	"approved_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_type_capability_check" CHECK (
        (
          "organizations"."type" in (
            'HOUSEHOLD',
            'RESTAURANT',
            'HOTEL',
            'GROCERY_STORE',
            'FOOD_BUSINESS',
            'EVENT_ORGANIZER',
            'OTHER'
          )
          and "organizations"."capability" = 'DONATE'
        )
        or (
          "organizations"."type" in (
            'NGO',
            'SHELTER',
            'COMMUNITY_KITCHEN',
            'COLLECTION_CENTER'
          )
          and "organizations"."capability" = 'RECEIVE'
        )
        or (
          "organizations"."type" = 'TRANSPORT_PROVIDER'
          and "organizations"."capability" = 'TRANSPORT'
        )
      )
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"role" "membership_role" NOT NULL,
	"status" "membership_status" DEFAULT 'ACTIVE' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_ended_at_consistency_check" CHECK (
        (
          "memberships"."status" = 'ACTIVE'
          and "memberships"."ended_at" is null
        )
        or (
          "memberships"."status" = 'INACTIVE'
          and "memberships"."ended_at" is not null
        )
      )
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "organization_locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"address_line1" text NOT NULL,
	"address_line2" text,
	"city" text NOT NULL,
	"state" text NOT NULL,
	"postal_code" text NOT NULL,
	"country" text NOT NULL,
	"location" geography(Point,4326) NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"status" "location_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_locations" ADD CONSTRAINT "organization_locations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "users_platform_role_idx" ON "users" USING btree ("platform_role");--> statement-breakpoint
CREATE INDEX "organizations_status_type_idx" ON "organizations" USING btree ("status","type");--> statement-breakpoint
CREATE INDEX "organizations_created_by_user_id_idx" ON "organizations" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_one_active_per_user_org_uidx" ON "memberships" USING btree ("user_id","organization_id") WHERE "memberships"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "memberships_organization_id_status_idx" ON "memberships" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "memberships_user_id_status_idx" ON "memberships" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_locations_one_active_primary_uidx" ON "organization_locations" USING btree ("organization_id") WHERE "organization_locations"."is_primary" = true and "organization_locations"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "organization_locations_organization_id_status_idx" ON "organization_locations" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "organization_locations_location_gix" ON "organization_locations" USING gist ("location");