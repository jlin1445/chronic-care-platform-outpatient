ALTER TABLE "users"
ADD COLUMN "mfaSecretEnc" BYTEA,
ADD COLUMN "mfaRecoveryHashes" TEXT;
