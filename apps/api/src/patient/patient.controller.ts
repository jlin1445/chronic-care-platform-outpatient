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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { MeasurementType } from '../store/store.types';
import {
  BaselineDto,
  ConsentDto,
  FollowUpResponseDto,
  CreateMedicationDto,
  LifestyleCheckinDto,
  MeasurementDto,
} from './patient.dto';
import { PatientService } from './patient.service';
import { CancelReferralAppointmentDto } from './referral-action.dto';
import { RebookReferralDto } from './rebook.dto';
import { PatientTransferService } from './transfer.service';
import { CreateTransferRequestDto } from './transfer.dto';

@Roles('patient')
@Controller('me')
export class PatientController {
  constructor(
    private readonly patient: PatientService,
    private readonly transfers: PatientTransferService,
  ) {}

  @Get()
  me(@CurrentUser() user: AuthUser) {
    return this.patient.me(user);
  }

  @Get('service')
  service(@CurrentUser() user: AuthUser) {
    return this.patient.service(user);
  }

  @Get('partner-messages')
  partnerMessages(@CurrentUser() user: AuthUser) {
    return this.patient.partnerMessages(user);
  }

  @Post('partner-messages')
  sendPartnerMessage(
    @CurrentUser() user: AuthUser,
    @Body() body: { body?: string },
  ) {
    return this.patient.sendPartnerMessage(user, String(body?.body ?? ''));
  }

  @Get('health-actions')
  healthActions(
    @CurrentUser() user: AuthUser,
    @Query('week') week?: string,
  ) {
    return this.patient.healthActions(user, week);
  }

  @Post('health-actions/checkins')
  saveHealthAction(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      weekKey?: string;
      actionIndex?: number;
      domain?: string;
      action?: string;
      completed?: boolean;
    },
  ) {
    return this.patient.saveHealthAction(user, {
      weekKey: body?.weekKey,
      actionIndex: Number(body?.actionIndex ?? -1),
      domain: String(body?.domain ?? ''),
      action: String(body?.action ?? ''),
      completed: Boolean(body?.completed),
    });
  }

  @Get('care-team')
  careTeam(@CurrentUser() user: AuthUser) {
    return this.patient.careTeam(user);
  }

  @Get('clinician-messages')
  clinicianMessages(@CurrentUser() user: AuthUser) {
    return this.patient.clinicianMessages(user);
  }

  @Post('clinician-messages')
  sendClinicianMessage(
    @CurrentUser() user: AuthUser,
    @Body() body: { body?: string },
  ) {
    return this.patient.sendClinicianMessage(user, String(body?.body ?? ''));
  }

  @Get('referrals')
  referrals(@CurrentUser() user: AuthUser) {
    return this.patient.referrals(user);
  }

  @Get('transfer-options')
  transferOptions(@CurrentUser() user: AuthUser) {
    return this.transfers.options(user);
  }

  @Get('transfer-requests')
  transferRequests(@CurrentUser() user: AuthUser) {
    return this.transfers.listMine(user);
  }

  @Post('transfer-requests')
  createTransferRequest(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateTransferRequestDto,
  ) {
    return this.transfers.create(user, dto.toOrgId, dto.reason);
  }

  @Post('transfer-requests/:id/cancel')
  cancelTransferRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.transfers.cancel(user, id);
  }

  @Post('transfer-requests/:id/handover/acknowledge')
  acknowledgeTransferHandover(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.transfers.acknowledgeHandover(user, id);
  }

  @Post('transfer-requests/:id/documents')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  uploadTransferDocument(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: Record<string, string>,
  ) {
    return this.patient.uploadTransferDocument(user, id, file, body.type);
  }

  @Get('care-plan')
  carePlan(@CurrentUser() user: AuthUser) {
    return this.patient.carePlan(user);
  }

  @Get('organizations')
  organizations(@CurrentUser() user: AuthUser) {
    return this.patient.organizations(user);
  }

  @Get('consents')
  consents(@CurrentUser() user: AuthUser) {
    return this.patient.consents(user);
  }

  @Post('consents')
  grantConsent(@CurrentUser() user: AuthUser, @Body() dto: ConsentDto) {
    return this.patient.grantConsent(user, dto);
  }

  @Get('consents/:id/pdf')
  async consentReceiptPdf(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Res() response: Response,
  ) {
    const buffer = await this.patient.consentReceiptPdf(user, id);
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="consent-${id}.pdf"`,
    );
    response.send(buffer);
  }

  @Delete('consents/id/:id')
  revokeConsentReceipt(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.patient.revokeConsentReceipt(user, id);
  }

  @Delete('consents/:purpose')
  revokeConsent(
    @CurrentUser() user: AuthUser,
    @Param('purpose') purpose: string,
  ) {
    return this.patient.revokeConsent(user, purpose);
  }

  @Post('tasks/:id/response')
  respondToFollowUp(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: FollowUpResponseDto,
  ) {
    return this.patient.respondToFollowUp(user, id, dto);
  }

  @Get('tasks')
  tasks(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
  ) {
    return this.patient.tasks(
      user,
      status === 'completed' || status === 'all' ? status : 'open',
    );
  }

  @Post('referrals/:id/confirm')
  confirmReferral(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.patient.confirmReferral(user, id);
  }

  @Post('referrals/:id/cancel')
  cancelReferralAppointment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CancelReferralAppointmentDto,
  ) {
    return this.patient.cancelReferralAppointment(user, id, dto.reason);
  }

  @Get('referrals/:id/slots')
  referralSlots(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.patient.referralSlots(user, id);
  }

  @Post('referrals/:id/rebook')
  requestReferralRebooking(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RebookReferralDto,
  ) {
    return this.patient.requestReferralRebooking(user, id, dto);
  }

  @Get('baseline')
  baseline(@CurrentUser() user: AuthUser) {
    return this.patient.baseline(user);
  }

  @Put('baseline')
  saveBaseline(@CurrentUser() user: AuthUser, @Body() dto: BaselineDto) {
    return this.patient.saveBaseline(user, dto);
  }

  @Get('lifestyle')
  lifestyle(@CurrentUser() user: AuthUser) {
    return this.patient.lifestyle(user);
  }

  @Post('lifestyle')
  saveLifestyle(
    @CurrentUser() user: AuthUser,
    @Body() dto: LifestyleCheckinDto,
  ) {
    return this.patient.saveLifestyle(user, dto);
  }

  @Get('bmi-trend')
  bmiTrend(
    @CurrentUser() user: AuthUser,
    @Query('days') days = '90',
  ) {
    const parsed = Number(days);
    return this.patient.bmiTrend(
      user,
      Number.isFinite(parsed) ? Math.min(Math.max(parsed, 7), 365) : 90,
    );
  }

  @Get('medications')
  listMedications(@CurrentUser() user: AuthUser) {
    return this.patient.listMedications(user);
  }

  @Post('medications')
  addMedication(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateMedicationDto,
  ) {
    return this.patient.addMedication(user, dto);
  }

  @Post('medications/:id/stop')
  stopMedication(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.patient.stopMedication(user, id);
  }

  @Post('measurements')
  createMeasurement(
    @CurrentUser() user: AuthUser,
    @Body() dto: MeasurementDto,
  ) {
    return this.patient.createMeasurement(user, dto);
  }

  @Get('measurements/page')
  pageMeasurements(
    @CurrentUser() user: AuthUser,
    @Query('type') type?: MeasurementType,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('timing') timing?: string,
    @Query('medicationState') medicationState?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const parsedDays = days ? Number(days) : undefined;
    const parsedPage = page ? Number(page) : 1;
    const parsedSize = pageSize ? Number(pageSize) : 20;
    return this.patient.pageMeasurements(
      user,
      type,
      parsedDays && Number.isFinite(parsedDays)
        ? Math.min(Math.max(parsedDays, 1), 365)
        : undefined,
      from,
      to,
      { timing, medicationState },
      Number.isFinite(parsedPage) ? parsedPage : 1,
      Number.isFinite(parsedSize)
        ? Math.min(Math.max(parsedSize, 1), 100)
        : 20,
    );
  }

  @Get('measurements/export.csv')
  async exportMeasurements(
    @CurrentUser() user: AuthUser,
    @Res() response: Response,
    @Query('type') type?: MeasurementType,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('timing') timing?: string,
    @Query('medicationState') medicationState?: string,
  ) {
    const parsedDays = days ? Number(days) : undefined;
    const exported = await this.patient.exportMeasurements(
      user,
      type,
      parsedDays && Number.isFinite(parsedDays)
        ? Math.min(Math.max(parsedDays, 1), 365)
        : undefined,
      from,
      to,
      { timing, medicationState },
    );
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${exported.filename}"`,
    );
    response.send(exported.csv);
  }

  @Get('measurements')
  listMeasurements(
    @CurrentUser() user: AuthUser,
    @Query('type') type?: MeasurementType,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedDays = days ? Number(days) : undefined;
    const parsedLimit = limit ? Number(limit) : 200;
    return this.patient.listMeasurements(
      user,
      type,
      parsedDays && Number.isFinite(parsedDays)
        ? Math.min(Math.max(parsedDays, 1), 365)
        : undefined,
      from,
      to,
    );
  }

  @Get('trends')
  trends(
    @CurrentUser() user: AuthUser,
    @Query('metric') metric: MeasurementType = 'blood_pressure',
    @Query('days') days = '30',
    @Query('timing') timing?: string,
    @Query('medicationState') medicationState?: string,
  ) {
    const parsed = Number(days);
    return this.patient.trends(
      user,
      metric,
      Number.isFinite(parsed) ? Math.min(Math.max(parsed, 7), 365) : 30,
      { timing, medicationState },
    );
  }

  @Post('documents')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  uploadDocument(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: Record<string, string>,
  ) {
    return this.patient.uploadDocument(user, file, body.type || 'lab_report', {
      examDate: body.examDate,
      institution: body.institution,
      department: body.department,
      relatedDisease: body.relatedDisease,
      pageCount: body.pageCount,
      source: body.source,
      consentVersion: body.consentVersion,
      note: body.note,
    });
  }

  @Get('documents')
  listDocuments(@CurrentUser() user: AuthUser) {
    return this.patient.listDocuments(user);
  }

  @Get('lab-results')
  labResults(@CurrentUser() user: AuthUser) {
    return this.patient.labResults(user);
  }

  @Get('documents/:id/download')
  async downloadDocument(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Res() response: Response,
  ) {
    const file = await this.patient.getDocumentFile(user, id);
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
}
