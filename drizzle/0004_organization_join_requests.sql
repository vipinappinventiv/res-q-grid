CREATE TYPE "public"."organization_join_request_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "organization_join_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"message" text,
	"status" "organization_join_request_status" NOT NULL,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_join_requests_review_metadata_check" CHECK (
        (
          "organization_join_requests"."status" in ('APPROVED', 'REJECTED')
          and "organization_join_requests"."reviewed_by_user_id" is not null
          and "organization_join_requests"."reviewed_at" is not null
        )
        or (
          "organization_join_requests"."status" in ('PENDING', 'CANCELLED')
          and "organization_join_requests"."reviewed_by_user_id" is null
          and "organization_join_requests"."reviewed_at" is null
        )
      ),
	CONSTRAINT "organization_join_requests_message_length_check" CHECK ("organization_join_requests"."message" is null or char_length("organization_join_requests"."message") <= 500),
	CONSTRAINT "organization_join_requests_review_note_length_check" CHECK ("organization_join_requests"."review_note" is null or char_length("organization_join_requests"."review_note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "organization_join_requests" ADD CONSTRAINT "organization_join_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_join_requests" ADD CONSTRAINT "organization_join_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_join_requests" ADD CONSTRAINT "organization_join_requests_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "organization_join_requests_one_pending_per_user_org_uidx" ON "organization_join_requests" USING btree ("organization_id","user_id") WHERE "organization_join_requests"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "organization_join_requests_org_status_created_id_idx" ON "organization_join_requests" USING btree ("organization_id","status","created_at","id");--> statement-breakpoint
CREATE INDEX "organization_join_requests_user_status_created_id_idx" ON "organization_join_requests" USING btree ("user_id","status","created_at","id");