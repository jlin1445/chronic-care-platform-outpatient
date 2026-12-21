ALTER TABLE "service_packages"
  ADD COLUMN IF NOT EXISTS "customLabel" VARCHAR(100);
