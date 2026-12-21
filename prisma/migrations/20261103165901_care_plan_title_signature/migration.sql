-- AlterTable
ALTER TABLE "care_plans" ADD COLUMN     "signedAt" TIMESTAMPTZ(6),
ADD COLUMN     "title" VARCHAR(200) NOT NULL DEFAULT '慢病管理计划';
