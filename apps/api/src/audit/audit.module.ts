import { Module } from '@nestjs/common';
import { AuditController } from './audit.controller';
import { AuditScopeService } from './audit-scope.service';
import { MaintenanceController } from '../admin/maintenance.controller';
import { MaintenanceService } from '../admin/maintenance.service';
import { StaffController } from '../admin/staff.controller';
import { StaffService } from '../admin/staff.service';
import { PatientInviteController } from '../admin/patient-invite.controller';
import { PatientInviteService } from '../admin/patient-invite.service';
import { LoginAuditController } from '../admin/login-audit.controller';
import { LoginAuditService } from '../admin/login-audit.service';
import { AccessService } from '../admin/access.service';
import { AnalyticsController } from '../admin/analytics.controller';
import { AnalyticsService } from '../admin/analytics.service';
import { BreakGlassAuditController } from '../admin/break-glass-audit.controller';
import { BreakGlassAuditService } from '../admin/break-glass-audit.service';
import { BreakGlassIncidentWorker } from '../admin/break-glass-incident.worker';
import { OrganizationProfileReviewWorker } from '../admin/organization-profile-review.worker';
import { PatientBindingController } from '../admin/patient-binding.controller';
import { PatientBindingService } from '../admin/patient-binding.service';
import { PatientTransferAdminController } from '../admin/patient-transfer.controller';
import { PatientTransferService } from '../patient/transfer.service';
import { ServicePackageController } from '../admin/service-package.controller';
import { ServicePackageService } from '../admin/service-package.service';
import { PatientExportApprovalController } from '../admin/patient-export-approval.controller';
import { PatientExportApprovalService } from '../admin/patient-export-approval.service';
import { DisplayController } from '../admin/display.controller';
import { DisplayService } from '../admin/display.service';
import { SharingAgreementController } from '../admin/sharing-agreement.controller';
import { SharingAgreementService } from '../admin/sharing-agreement.service';
import { IntegrationController } from '../admin/integration.controller';
import { IntegrationService } from '../admin/integration.service';
import { IntegrationExternalController } from '../admin/integration-external.controller';
import { FhirService } from '../admin/fhir.service';
import { IntegrationAuthService } from '../admin/integration-auth.service';
import { IntegrationKeyController } from '../admin/integration-key.controller';

@Module({
  controllers: [
    AuditController,
    MaintenanceController,
    StaffController,
    PatientInviteController,
    LoginAuditController,
    AnalyticsController,
    PatientBindingController,
    PatientTransferAdminController,
    BreakGlassAuditController,
    ServicePackageController,
    PatientExportApprovalController,
    DisplayController,
    SharingAgreementController,
    IntegrationController,
    IntegrationExternalController,
    IntegrationKeyController,
  ],
  providers: [
    AuditScopeService,
    PatientBindingService,
    PatientTransferService,
    BreakGlassAuditService,
    BreakGlassIncidentWorker,
    OrganizationProfileReviewWorker,
    MaintenanceService,
    StaffService,
    PatientInviteService,
    LoginAuditService,
    AccessService,
    AnalyticsService,
    ServicePackageService,
    PatientExportApprovalService,
    DisplayService,
    SharingAgreementService,
    IntegrationService,
    FhirService,
    IntegrationAuthService,
  ],
})
export class AuditModule {}
