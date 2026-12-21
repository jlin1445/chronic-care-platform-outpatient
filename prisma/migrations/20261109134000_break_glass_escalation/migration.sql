ALTER TABLE "break_glass_incidents"
ADD COLUMN "escalatedAt" TIMESTAMPTZ(6),
ADD COLUMN "escalationLevel" INTEGER NOT NULL DEFAULT 0;
