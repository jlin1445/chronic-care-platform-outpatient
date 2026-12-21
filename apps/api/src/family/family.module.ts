import { Module } from '@nestjs/common';
import { PatientModule } from '../patient/patient.module';
import {
  AdminFamilyController,
  FamilyController,
} from './family.controller';
import { FamilyService } from './family.service';
import { FamilyWeeklyReportWorker } from './family-weekly-report.worker';
import { FamilyAlertDigestWorker } from './family-alert-digest.worker';
import { FamilyCareTaskReminderWorker } from './family-care-task-reminder.worker';

@Module({
  imports: [PatientModule],
  controllers: [FamilyController, AdminFamilyController],
  providers: [FamilyService, FamilyWeeklyReportWorker, FamilyAlertDigestWorker, FamilyCareTaskReminderWorker],
})
export class FamilyModule {}
