-- AlterTable
ALTER TABLE "patient_invites" ADD COLUMN     "birthDate" DATE,
ADD COLUMN     "idHash" CHAR(64),
ADD COLUMN     "sex" VARCHAR(10);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "passwordHash" VARCHAR(255),
ADD COLUMN     "passwordResetExpiresAt" TIMESTAMPTZ(6),
ADD COLUMN     "passwordResetHash" CHAR(64);
