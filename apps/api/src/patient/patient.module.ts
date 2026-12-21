import { Module } from '@nestjs/common';
import { PatientController } from './patient.controller';
import { PatientService } from './patient.service';
import { PatientTransferService } from './transfer.service';
import { TransferFollowUpWorker } from './transfer-followup.worker';
import { WaistRetestWorker } from './waist-retest.worker';
import { PlanFollowUpReminderWorker } from './plan-followup-reminder.worker';
import { ServiceSubscriptionWorker } from './service-subscription.worker';
import { RuleModule } from '../rule/rule.module';
import { CareGapModule } from '../care-gap/care-gap.module';

@Module({
  imports: [RuleModule, CareGapModule],
  controllers: [PatientController],
  providers: [
    PatientService,
    PatientTransferService,
    TransferFollowUpWorker,
    WaistRetestWorker,
    PlanFollowUpReminderWorker,
    ServiceSubscriptionWorker,
  ],
  exports: [PatientService],
})
export class PatientModule {}
