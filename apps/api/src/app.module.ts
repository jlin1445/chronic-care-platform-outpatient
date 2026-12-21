import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppConfigModule } from './config/config.module';
import { StoreModule } from './store/store.module';
import { AuthModule } from './auth/auth.module';
import { PatientModule } from './patient/patient.module';
import { ClinicianModule } from './clinician/clinician.module';
import { AuditModule } from './audit/audit.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PartnerModule } from './partner/partner.module';
import { PartnerSuggestionModule } from './partner-suggestion/partner-suggestion.module';
import { FamilyModule } from './family/family.module';
import { KnowledgeAdminModule } from './knowledge-admin/knowledge-admin.module';
import { DeveloperModule } from './developer/developer.module';
import { KnowledgeModule } from './knowledge/knowledge.module';
import { DataImportModule } from './data-import/data-import.module';
import { RuleModule } from './rule/rule.module';
import { HealthController } from './health.controller';
import { AppVersionController } from './app-version.controller';
import { MonitoringService } from './monitoring/monitoring.service';
import { AuthGuard } from './common/auth.guard';
import { RolesGuard } from './common/roles.guard';

@Module({
  imports: [
    AppConfigModule,
    StoreModule,
    AuthModule,
    RuleModule,
    PatientModule,
    ClinicianModule,
    AuditModule,
    NotificationsModule,
    PartnerModule,
    PartnerSuggestionModule,
    FamilyModule,
    KnowledgeAdminModule,
    DeveloperModule,
    KnowledgeModule,
    DataImportModule,
  ],
  controllers: [HealthController, AppVersionController],
  providers: [
    MonitoringService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}

