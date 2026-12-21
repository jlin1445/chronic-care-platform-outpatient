CREATE TABLE "referral_slots" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "orgId" UUID NOT NULL,
  "department" VARCHAR(100) NOT NULL,
  "doctorId" VARCHAR(64),
  "startsAt" TIMESTAMPTZ(6) NOT NULL,
  "endsAt" TIMESTAMPTZ(6),
  "capacity" INTEGER NOT NULL DEFAULT 1,
  "booked" INTEGER NOT NULL DEFAULT 0,
  "status" VARCHAR(20) NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "referral_slots_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "referral_slots_orgId_startsAt_idx" ON "referral_slots"("orgId", "startsAt");
ALTER TABLE "referral_slots" ADD CONSTRAINT "referral_slots_orgId_fkey"
FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
