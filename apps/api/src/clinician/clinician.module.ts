import { Module } from '@nestjs/common';
import { BreakGlassController } from './break-glass.controller';
import { PatientHandoverController } from './patient-handover.controller';
import { PatientHandoverService } from './patient-handover.service';
import { ClinicianController } from './clinician.controller';
import { ClinicianService } from './clinician.service';
import { ExportJobRecoveryWorker } from './export-job-recovery.worker';
import { PatientScopeGuard } from './patient-scope.guard';
import { S0EscalationWorker } from './s0-escalation.worker';
import { CareGapModule } from '../care-gap/care-gap.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { S0Notifier } from './s0-notifier';
import { S2FollowUpWorker } from './s2-followup.worker';
import { ReferralAppointmentWorker } from './referral-appointment.worker';
import { ReferralNoShowWorker } from './referral-no-show.worker';
import { ReferralRebookWorker } from './referral-rebook.worker';

@Module({
  imports: [CareGapModule, KnowledgeModule],
  controllers: [ClinicianController, BreakGlassController, PatientHandoverController],
  providers: [
    ClinicianService,
    ExportJobRecoveryWorker,
    PatientHandoverService,
    PatientScopeGuard,
    S0Notifier,
    S0EscalationWorker,
    S2FollowUpWorker,
    ReferralAppointmentWorker,
    ReferralNoShowWorker,
    ReferralRebookWorker,
  ],
})
export class ClinicianModule {}
