import { Module } from '@nestjs/common';
import { PartnerAdminController } from './partner-admin.controller';
import { PartnerController } from './partner.controller';
import { PartnerGuard } from './partner.guard';
import { PartnerMeController } from './partner-me.controller';
import { PartnerOrgController } from './partner-org.controller';
import { PartnerService } from './partner.service';
import { HealthActionReminderWorker } from './health-action-reminder.worker';
import { CgmAgentService } from './cgm-agent.service';

@Module({
  controllers: [
    PartnerController,
    PartnerMeController,
    PartnerOrgController,
    PartnerAdminController,
  ],
  providers: [PartnerService, PartnerGuard, HealthActionReminderWorker, CgmAgentService],
  exports: [PartnerService, CgmAgentService],
})
export class PartnerModule {}
