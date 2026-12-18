ALTER TABLE "organizations" DROP CONSTRAINT "organizations_rejected_by_user_id_users_id_fk";
--> statement-breakpoint
DROP INDEX "organizations_rejected_by_user_id_idx";--> statement-breakpoint
ALTER TABLE "organizations" DROP COLUMN "rejection_reason";--> statement-breakpoint
ALTER TABLE "organizations" DROP COLUMN "rejected_at";--> statement-breakpoint
ALTER TABLE "organizations" DROP COLUMN "rejected_by_user_id";