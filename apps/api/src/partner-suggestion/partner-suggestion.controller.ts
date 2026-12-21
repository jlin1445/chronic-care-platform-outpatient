import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { PartnerSuggestionService } from './partner-suggestion.service';
import {
  CreatePartnerSuggestionDto,
  ReviewPartnerSuggestionDto,
  UpdatePartnerSuggestionDto,
} from './partner-suggestion.dto';
import { PrescriptionCheckinDto } from './patient-prescription-checkin.dto';
import { CompletePartnerFollowUpDto, PatientAppointmentResponseDto, RateServiceAppointmentDto, ServiceAttentionDto } from './partner-follow-up.dto';
import { CreatePartnerFollowUpTaskDto } from './create-partner-follow-up-task.dto';

@Roles('health_manager')
@Controller('partner/me')
export class PartnerSuggestionController {
  constructor(private readonly suggestions: PartnerSuggestionService) {}

  @Get('partner-suggestions')
  list(@CurrentUser() user: AuthUser) {
    return this.suggestions.partnerList(user);
  }

  @Get('patients/:patientId/partner-suggestions')
  listForPatient(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
  ) {
    return this.suggestions.partnerList(user, patientId);
  }

  @Post('patients/:patientId/partner-suggestions')
  create(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
    @Body() dto: CreatePartnerSuggestionDto,
  ) {
    return this.suggestions.partnerCreate(user, {
      ...dto,
      patientId,
    });
  }

  @Put('partner-suggestions/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdatePartnerSuggestionDto,
  ) {
    return this.suggestions.partnerUpdate(user, id, dto);
  }

  @Post('partner-suggestions/:id/submit')
  submit(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.suggestions.partnerSubmit(user, id);
  }

  @Post('patients/:patientId/follow-up-tasks')
  createFollowUpTask(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
    @Body() dto: CreatePartnerFollowUpTaskDto,
  ) {
    return this.suggestions.partnerCreateFollowUpTask(user, patientId, dto);
  }

  @Get('follow-up-tasks')
  followUpTasks(@CurrentUser() user: AuthUser) {
    return this.suggestions.partnerFollowUpTasks(user);
  }

  @Post('follow-up-tasks/:id/start')
  startFollowUp(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.suggestions.startPartnerFollowUpTask(user, id);
  }

  @Post('follow-up-tasks/:id/accept-reschedule')
  acceptReschedule(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.suggestions.acceptReschedule(user, id);
  }

  @Post('follow-up-tasks/:id/complete')
  completeFollowUp(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CompletePartnerFollowUpDto,
  ) {
    return this.suggestions.completePartnerFollowUpTask(user, id, dto);
  }
}

@Roles('gp', 'specialist')
@Controller('clinician')
export class ClinicianPartnerSuggestionController {
  constructor(private readonly suggestions: PartnerSuggestionService) {}

  @Get('partner-suggestions')
  queue(@CurrentUser() user: AuthUser) {
    return this.suggestions.clinicianQueue(user);
  }

  @Post('partner-suggestions/:id/review')
  review(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ReviewPartnerSuggestionDto,
  ) {
    return this.suggestions.clinicianReview(user, id, dto);
  }

  @Get('lifestyle-prescriptions/adherence')
  adherence(@CurrentUser() user: AuthUser) {
    return this.suggestions.clinicianAdherence(user);
  }

  @Get('partner-follow-up-tasks')
  followUpTasks(@CurrentUser() user: AuthUser) {
    return this.suggestions.clinicianFollowUpTasks(user);
  }

  @Get('patients/:patientId/service-appointments')
  patientServiceAppointments(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
  ) {
    return this.suggestions.clinicianPatientServiceAppointments(user, patientId);
  }

  @Post('patients/:patientId/service-appointments/:id/attention')
  serviceAttention(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
    @Param('id') id: string,
    @Body() dto: ServiceAttentionDto,
  ) {
    return this.suggestions.clinicianServiceAttention(user, patientId, id, dto);
  }

  @Post('partner-follow-up-tasks/escalate-overdue')
  escalateOverdueTasks() {
    return this.suggestions.runFollowUpTaskEscalations();
  }

  @Post('partner-follow-up-tasks/appointment-reminders/run')
  runAppointmentReminders() {
    return this.suggestions.runAppointmentReminders();
  }

  @Post('lifestyle-prescriptions/adherence-reminders/run')
  runAdherenceReminders() {
    return this.suggestions.runAdherenceReminders();
  }
}

@Roles('patient')
@Controller('me')
export class PatientPartnerSuggestionController {
  constructor(private readonly suggestions: PartnerSuggestionService) {}

  @Get('partner-suggestions')
  list(@CurrentUser() user: AuthUser) {
    return this.suggestions.patientList(user);
  }

  @Post('lifestyle-prescriptions/:id/checkins')
  checkin(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: PrescriptionCheckinDto,
  ) {
    return this.suggestions.patientCheckin(user, id, dto);
  }

  @Get('lifestyle-prescriptions/:id/checkins')
  checkins(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.suggestions.patientCheckins(user, id);
  }

  @Get('lifestyle-prescriptions/:id/adherence')
  adherence(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.suggestions.patientAdherence(user, id);
  }

  @Get('service-appointments')
  serviceAppointments(@CurrentUser() user: AuthUser) {
    return this.suggestions.patientServiceAppointments(user);
  }

  @Post('service-appointments/:id/respond')
  respondServiceAppointment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: PatientAppointmentResponseDto,
  ) {
    return this.suggestions.respondServiceAppointment(user, id, dto);
  }

  @Post('service-appointments/:id/rate')
  rateServiceAppointment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RateServiceAppointmentDto,
  ) {
    return this.suggestions.rateServiceAppointment(user, id, dto);
  }
}
