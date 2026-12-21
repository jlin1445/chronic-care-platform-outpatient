import { Module } from '@nestjs/common';
import { PartnerModule } from '../partner/partner.module';
import {
  ClinicianPartnerSuggestionController,
  PartnerSuggestionController,
  PatientPartnerSuggestionController,
} from './partner-suggestion.controller';
import { PartnerSuggestionService } from './partner-suggestion.service';
import { LifestyleAdherenceWorker } from './lifestyle-adherence.worker';

@Module({
  imports: [PartnerModule],
  controllers: [
    PartnerSuggestionController,
    ClinicianPartnerSuggestionController,
    PatientPartnerSuggestionController,
  ],
  providers: [PartnerSuggestionService, LifestyleAdherenceWorker],
})
export class PartnerSuggestionModule {}
