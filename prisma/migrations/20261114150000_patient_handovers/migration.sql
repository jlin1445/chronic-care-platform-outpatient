CREATE TABLE IF NOT EXISTS "patient_handovers" (
  "id" UUID PRIMARY KEY,
  "patient_id" UUID NOT NULL,
  "from_clinician_id" UUID NOT NULL,
  "to_clinician_id" UUID NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "reason" TEXT,
  "summary" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "accepted_at" TIMESTAMPTZ,
  "rejected_at" TIMESTAMPTZ,
  "cancelled_at" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS "patient_handovers_patient_idx"
  ON "patient_handovers" ("patient_id", "created_at");
CREATE INDEX IF NOT EXISTS "patient_handovers_to_idx"
  ON "patient_handovers" ("to_clinician_id", "status");
CREATE INDEX IF NOT EXISTS "patient_handovers_from_idx"
  ON "patient_handovers" ("from_clinician_id", "status");