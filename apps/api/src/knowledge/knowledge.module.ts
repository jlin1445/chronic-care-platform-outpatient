import { Module } from '@nestjs/common';
import { KnowledgeController } from './knowledge.controller';
import { PatientEducationController } from './patient-education.controller';
import { KnowledgeService } from './knowledge.service';
import { PatientScopeGuard } from '../clinician/patient-scope.guard';

@Module({
  controllers: [KnowledgeController, PatientEducationController],
  providers: [KnowledgeService, PatientScopeGuard],
  exports: [KnowledgeService],
})
export class KnowledgeModule {}
