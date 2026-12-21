ALTER TABLE "referrals"
ADD COLUMN "toDepartment" VARCHAR(100),
ADD COLUMN "toDoctorId" VARCHAR(64),
ADD COLUMN "appointmentAt" TIMESTAMPTZ(6);
