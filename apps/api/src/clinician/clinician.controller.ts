import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { AlertSeverity, AlertStatus } from '../store/store.types';
import {
  AckAlertDto,
  CloseAlertDto,
  CompleteFollowUpAlertDto,
  PatientTargetsDto,
  SnoozeAlertDto,
  UnsnoozeAlertDto,
  CancelPartnerRequestDto,
  CreateFollowUpDto,
  CreatePartnerServiceRequestDto,
  EscalateAlertDto,
  ResolvePartnerEscalationDto,
} from './clinician.dto';
import { ClinicianService } from './clinician.service';
import { FollowUpActionDto } from './follow-up-action.dto';
import { BatchClaimAlertsDto } from './batch-alert.dto';
import { BatchAssignAlertsDto } from './batch-assign.dto';
import { ScheduleReferralDto } from './referral-schedule.dto';
import { CancelAppointmentDto } from './cancel-appointment.dto';
import { NoShowDto } from './no-show.dto';
import { DeclineRebookDto } from './decline-rebook.dto';
import { CreateReferralSlotDto } from './referral-slot.dto';
import { PatientScopeGuard } from './patient-scope.guard';
import { HeavyTaskGuard } from '../common/heavy-task.guard';
import { CarePlanDto, SignCarePlanDto } from './care-plan.dto';
import { CreateLabResultDto } from './lab-result.dto';
import { SendPatientMessageDto } from './send-message.dto';
import {
  CompleteReferralDto,
  CreateReferralDto,
  DeclineReferralDto,
} from './referral.dto';

@Roles('gp', 'specialist')
@UseGuards(PatientScopeGuard)
@Controller('clinician')
export class ClinicianController {
  constructor(private readonly clinician: ClinicianService) {}

  @Get('worklist')
  worklist(@CurrentUser() user: AuthUser) {
    return this.clinician.worklist(user);
  }

  @Get('care-gaps/overview')
  careGapOverview(@CurrentUser() user: AuthUser) {
    return this.clinician.careGapOverview(user);
  }

  @Post('transfer-follow-ups/:id/claim')
  claimTransferFollowUp(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.clinician.claimTransferFollowUp(user, id);
  }

  @Get('escalation-policy')
  escalationPolicy() {
    return this.clinician.escalationPolicy();
  }

  @Post('escalations/run')
  runEscalations() {
    return this.clinician.runEscalations();
  }

  @Post('follow-ups/run')
  runFollowUpEscalations() {
    return this.clinician.runFollowUpEscalations();
  }

  @Get('alerts/:id/events')
  alertEvents(@Param('id') id: string) {
    return this.clinician.alertEvents(id);
  }

  @Post('alerts/:id/escalate')
  escalate(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: EscalateAlertDto,
  ) {
    return this.clinician.escalate(user, id, dto);
  }

  @Get('alerts')
  alerts(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: AlertStatus,
    @Query('severity') severity?: AlertSeverity,
  ) {
    return this.clinician.listAlerts(user, status, severity);
  }

  @Get('assignable-users')
  assignableUsers(@CurrentUser() user: AuthUser) {
    return this.clinician.assignableUsers(user);
  }

  @Post('alerts/batch-assign')
  batchAssign(
    @CurrentUser() user: AuthUser,
    @Body() dto: BatchAssignAlertsDto,
  ) {
    return this.clinician.batchAssign(
      user,
      dto.alertIds,
      dto.assigneeId,
    );
  }

  @Post('alerts/batch-claim')
  batchClaim(
    @CurrentUser() user: AuthUser,
    @Body() dto: BatchClaimAlertsDto,
  ) {
    return this.clinician.batchClaim(user, dto.alertIds);
  }

  @Post('alerts/:id/ack')
  acknowledge(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AckAlertDto,
  ) {
    return this.clinician.acknowledge(user, id, dto);
  }

  @Post('alerts/:id/snooze')
  snooze(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SnoozeAlertDto,
  ) {
    return this.clinician.snooze(user, id, dto);
  }

  @Post('alerts/:id/unsnooze')
  unsnooze(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UnsnoozeAlertDto,
  ) {
    return this.clinician.unsnooze(user, id, dto);
  }

  @Post('alerts/:id/close')
  close(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CloseAlertDto,
  ) {
    return this.clinician.close(user, id, dto);
  }

  @Post('alerts/:id/follow-up')
  completeFollowUp(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CompleteFollowUpAlertDto,
  ) {
    return this.clinician.completeFollowUpAlert(user, id, dto);
  }

  @Post('partner-escalations/:id/resolve')
  resolvePartnerEscalation(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ResolvePartnerEscalationDto,
  ) {
    return this.clinician.resolvePartnerEscalation(user, id, dto);
  }

  @Get('patients')
  patients(@CurrentUser() user: AuthUser) {
    return this.clinician.listPatients(user);
  }

  @Get('patients/summary')
  patientAccessSummary(@CurrentUser() user: AuthUser) {
    return this.clinician.patientAccessSummary(user);
  }

  @Get('patients/search')
  searchPatients(
    @CurrentUser() user: AuthUser,
    @Query('q') q = '',
  ) {
    return this.clinician.searchPatients(user, q);
  }

  @Get('patients/:id/targets')
  patientTargets(@Param('id') id: string) {
    return this.clinician.getPatientTargets(id);
  }

  @Put('patients/:id/targets')
  setPatientTargets(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: PatientTargetsDto,
  ) {
    return this.clinician.setPatientTargets(user, id, dto);
  }

  @Delete('patients/:id/targets')
  clearPatientTargets(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.clinician.clearPatientTargets(user, id);
  }

  @Get('patients/:id')
  patient(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clinician.patientDetail(user, id);
  }

  @Get('export-history')
  exportHistory(@CurrentUser() user: AuthUser) {
    return this.clinician.exportHistory(user);
  }

  @Post('exports/requests')
  createExportRequest(
    @CurrentUser() user: AuthUser,
    @Body()
    body: { patientIds?: string[]; from?: string; to?: string },
  ) {
    return this.clinician.createExportRequest(
      user,
      body.patientIds ?? [],
      body.from,
      body.to,
    );
  }

  @Get('exports/requests')
  exportRequests(@CurrentUser() user: AuthUser) {
    return this.clinician.exportRequests(user);
  }

  @Delete('exports/requests/:id')
  cancelExportRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.clinician.cancelExportRequest(user, id);
  }

  @Post('exports/requests/:id/start')
  startApprovedExportRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.clinician.startApprovedExportRequest(user, id);
  }

  @Post('exports/requests/:id/download')
  @UseGuards(HeavyTaskGuard)
  async downloadExportRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const file = await this.clinician.downloadExportRequest(user, id);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"`,
    );
    res.send(file.buffer);
  }

  @Post('exports/jobs')
  createExportJob(
    @CurrentUser() user: AuthUser,
    @Body() body: { patientIds?: string[]; from?: string; to?: string },
  ) {
    return this.clinician.createExportJob(
      user,
      body.patientIds ?? [],
      body.from,
      body.to,
    );
  }

  @Get('exports/jobs')
  exportJobHistory(@CurrentUser() user: AuthUser) {
    return this.clinician.exportJobHistory(user);
  }

  @Get('exports/jobs/:id')
  exportJobStatus(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clinician.exportJobStatus(user, id);
  }

  @Get('exports/jobs/:id/download')
  async downloadExportJob(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const file = await this.clinician.downloadExportJob(user, id);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"`,
    );
    res.send(file.data);
  }

  @Post('exports/batch')
  @UseGuards(HeavyTaskGuard)
  async exportPatients(
    @CurrentUser() user: AuthUser,
    @Body()
    body: { patientIds?: string[]; from?: string; to?: string },
    @Res() res: Response,
  ) {
    const file = await this.clinician.exportPatients(
      user,
      body.patientIds ?? [],
      body.from,
      body.to,
    );
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"`,
    );
    res.send(file.buffer);
  }

  @Get('patients/:id/export')
  @UseGuards(HeavyTaskGuard)
  async exportPatient(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Res() res: Response,
  ) {
    const file = await this.clinician.exportPatient(user, id, from, to);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"`,
    );
    res.send(file.buffer);
  }

  @Get('patients/:id/documents')
  documents(@Param('id') id: string) {
    return this.clinician.patientDocuments(id);
  }

  @Post('patients/:id/documents/:documentId/verify')
  verifyDocument(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('documentId') documentId: string,
  ) {
    return this.clinician.verifyPatientDocument(user, id, documentId);
  }

  @Post('patients/:id/documents/:documentId/lab-results')
  addLabResult(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('documentId') documentId: string,
    @Body() dto: CreateLabResultDto,
  ) {
    return this.clinician.addPatientLabResult(user, id, documentId, dto);
  }

  @Get('patients/:id/lab-results')
  labResults(@Param('id') id: string) {
    return this.clinician.patientLabResults(id);
  }

  @Get('patients/:id/documents/:documentId/download')
  async downloadDocument(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('documentId') documentId: string,
    @Res() response: Response,
  ) {
    const file = await this.clinician.patientDocumentFile(user, id, documentId);
    const extension =
      file.mime === 'application/pdf'
        ? 'pdf'
        : file.mime === 'image/png'
          ? 'png'
          : 'jpg';
    response.setHeader('Content-Type', file.mime);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="report-${file.id}.${extension}"`,
    );
    response.send(file.data);
  }

  @Post('patients/:id/messages')
  sendPatientMessage(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SendPatientMessageDto,
  ) {
    return this.clinician.sendPatientMessage(user, id, dto.body);
  }

  @Get('patients/:id/care-plans')
  carePlans(@Param('id') id: string) {
    return this.clinician.carePlans(id);
  }

  @Post('patients/:id/care-plans')
  createCarePlan(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CarePlanDto,
  ) {
    return this.clinician.createCarePlan(user, id, dto);
  }

  @Put('care-plans/:id')
  updateCarePlan(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CarePlanDto,
  ) {
    return this.clinician.updateCarePlan(user, id, dto);
  }

  @Post('care-plans/:id/sign')
  signCarePlan(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SignCarePlanDto,
  ) {
    return this.clinician.signCarePlan(user, id, dto);
  }

  @Get('patients/:id/referrals')
  referrals(@Param('id') id: string) {
    return this.clinician.referrals(id);
  }

  @Post('patients/:id/referrals')
  createReferral(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreateReferralDto,
  ) {
    return this.clinician.createReferral(user, id, dto);
  }

  @Get('referral-targets')
  referralTargets(@CurrentUser() user: AuthUser) {
    return this.clinician.referralTargets(user);
  }

  @Get('referrals/inbox')
  referralInbox(@CurrentUser() user: AuthUser) {
    return this.clinician.referralInbox(user);
  }

  @Post('referrals/:id/accept')
  acceptReferral(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clinician.acceptReferral(user, id);
  }

  @Get('referral-slots')
  referralSlots(@CurrentUser() user: AuthUser) {
    return this.clinician.referralSlots(user);
  }

  @Post('referral-slots')
  createReferralSlot(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateReferralSlotDto,
  ) {
    return this.clinician.createReferralSlot(user, dto);
  }

  @Post('referrals/:id/schedule')
  scheduleReferral(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ScheduleReferralDto,
  ) {
    return this.clinician.scheduleReferral(user, id, dto);
  }

  @Post('referrals/:id/reschedule')
  rescheduleReferral(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ScheduleReferralDto,
  ) {
    return this.clinician.rescheduleReferral(user, id, dto);
  }

  @Post('referrals/:id/cancel-appointment')
  cancelReferralAppointment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CancelAppointmentDto,
  ) {
    return this.clinician.cancelReferralAppointment(user, id, dto.reason);
  }

  @Post('referrals/:id/check-in')
  checkInReferral(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clinician.checkInReferral(user, id);
  }

  @Post('referrals/:id/no-show')
  markReferralNoShow(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: NoShowDto,
  ) {
    return this.clinician.markReferralNoShow(user, id, dto.reason);
  }

  @Post('referrals/:id/rebook/decline')
  declineRebooking(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: DeclineRebookDto,
  ) {
    return this.clinician.declineRebooking(user, id, dto.reason);
  }

  @Post('referrals/:id/complete')
  completeReferral(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CompleteReferralDto,
  ) {
    return this.clinician.completeReferral(user, id, dto);
  }

  @Post('referrals/:id/return')
  returnReferral(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CompleteReferralDto,
  ) {
    return this.clinician.returnReferral(user, id, dto);
  }

  @Post('referrals/:id/decline')
  declineReferral(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: DeclineReferralDto,
  ) {
    return this.clinician.declineReferral(user, id, dto);
  }

  @Get('partner-organizations')
  partnerOrganizations() {
    return this.clinician.partnerOrganizations();
  }

  @Get('patients/:id/partner-requests')
  patientPartnerRequests(@Param('id') id: string) {
    return this.clinician.patientPartnerRequests(id);
  }

  @Post('patients/:id/partner-requests')
  createPartnerRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreatePartnerServiceRequestDto,
  ) {
    return this.clinician.createPartnerServiceRequest(user, id, dto);
  }

  @Post('patients/:id/partner-requests/:requestId/acknowledge')
  acknowledgePartnerRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('requestId') requestId: string,
  ) {
    return this.clinician.acknowledgePartnerRequest(user, id, requestId);
  }

  @Post('patients/:id/partner-requests/:requestId/cancel')
  cancelPartnerRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('requestId') requestId: string,
    @Body() dto: CancelPartnerRequestDto,
  ) {
    return this.clinician.cancelPartnerRequest(
      user,
      id,
      requestId,
      dto.reason,
    );
  }

  @Post('patients/:id/partner-requests/:requestId/complete')
  completePartnerRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('requestId') requestId: string,
  ) {
    return this.clinician.completePartnerRequest(user, id, requestId);
  }

  @Get('patients/:id/transfer-handover')
  transferHandover(@Param('id') id: string) {
    return this.clinician.transferHandover(id);
  }

  @Post('patients/:id/transfer-handover/sign')
  signTransferHandover(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.clinician.signTransferHandover(user, id);
  }

  @Post('patients/:id/transfer-handover/pdf')
  archiveTransferHandoverPdf(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.clinician.archiveTransferHandoverPdf(user, id);
  }

  @Post('patients/:id/transfer-handover/package/archive')
  archiveTransferHandoverPackage(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.clinician.archiveTransferHandoverPackage(user, id);
  }

  @Get('patients/:id/transfer-handover/package')
  async transferHandoverPackage(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Res() response: Response,
  ) {
    const result = await this.clinician.transferHandoverPackage(user, id);
    response.setHeader('Content-Type', 'application/zip');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename}"`,
    );
    response.setHeader('Cache-Control', 'private, no-store');
    response.send(result.buffer);
  }

  @Get('patients/:id/follow-ups')
  followUps(@Param('id') id: string) {
    return this.clinician.listFollowUps(id);
  }

  @Get('patients/:id/reminder-receipts')
  reminderReceipts(@Param('id') id: string) {
    return this.clinician.reminderReceipts(id);
  }

  @Post('patients/:id/follow-ups/:followUpId/remind')
  remindFollowUp(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('followUpId') followUpId: string,
  ) {
    return this.clinician.remindFollowUp(user, id, followUpId);
  }

  @Post('patients/:id/follow-ups/:followUpId/action')
  actOnWaistRetest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('followUpId') followUpId: string,
    @Body() dto: FollowUpActionDto,
  ) {
    return this.clinician.actOnWaistRetest(
      user,
      id,
      followUpId,
      dto.action,
      dto.days ?? 7,
    );
  }

  @Post('patients/:id/follow-ups')
  addFollowUp(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreateFollowUpDto,
  ) {
    return this.clinician.addFollowUp(user, id, dto);
  }
}
