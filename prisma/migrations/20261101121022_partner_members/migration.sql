-- AlterTable
ALTER TABLE "partner_engagements" ADD COLUMN     "memberId" UUID;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "partnerOrgId" UUID,
ADD COLUMN     "partnerRole" VARCHAR(20);

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_partnerOrgId_fkey" FOREIGN KEY ("partnerOrgId") REFERENCES "partner_organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
