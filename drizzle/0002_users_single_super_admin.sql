DO $$
DECLARE
  super_admin_count integer;
BEGIN
  SELECT COUNT(*)::integer INTO super_admin_count
  FROM "users"
  WHERE "platform_role" = 'SUPER_ADMIN';

  IF super_admin_count > 1 THEN
    RAISE EXCEPTION
      'Cannot create users_single_super_admin_idx: % Super Admin users already exist. Manual database review is required before applying this migration. No accounts were deleted or modified.',
      super_admin_count;
  END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX "users_single_super_admin_idx" ON "users" USING btree ("platform_role") WHERE "users"."platform_role" = 'SUPER_ADMIN';
