ALTER TABLE "users" RENAME COLUMN "phone_verified_at" TO "otp_verified_at";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "profile_pic_url" text;
