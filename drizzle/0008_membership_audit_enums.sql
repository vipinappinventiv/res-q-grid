ALTER TYPE "public"."audit_action" ADD VALUE 'MEMBERSHIP_ROLE_CHANGED';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'MEMBERSHIP_REMOVED';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'MEMBERSHIP_LEFT';--> statement-breakpoint
ALTER TYPE "public"."audit_resource_type" ADD VALUE 'MEMBERSHIP';