import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import {
  CreatePartnerEngagementDto,
  CreatePartnerEscalationDto,
} from './partner.dto';
import { PartnerService } from './partner.service';

@Roles('health_manager')
@Controller('partner/me')
export class PartnerMeController {
  constructor(private readonly partners: PartnerService) {}

  private orgId(user: AuthUser): string {
    if (!user.partnerOrgId) {
      throw new ForbiddenException('Partner organization is not bound to this user');
    }
    return user.partnerOrgId;
  }

  private memberScope(user: AuthUser): string | undefined {
    return user.partnerRole === 'admin' ? undefined : user.userId;
  }

  @Get('workbench')
  workbench(@CurrentUser() user: AuthUser) {
    return this.partners.partnerWorkbench(
      this.orgId(user),
      this.memberScope(user),
    );
  }

  @Post('health-action-reminders/run')
  runHealthActionReminders(@CurrentUser() user: AuthUser) {
    return this.partners.createHealthActionReminders(
      this.orgId(user),
      this.memberScope(user),
      user,
    );
  }

  @Get('service-quality')
  serviceQuality(@CurrentUser() user: AuthUser) {
    return this.partners.partnerServiceQuality(
      this.orgId(user),
      this.memberScope(user),
    );
  }

  @Get('assignments')
  assignments(@CurrentUser() user: AuthUser) {
    return this.partners.partnerAssignments(
      this.orgId(user),
      this.memberScope(user),
    );
  }

  @Get('patients/:patientId/messages')
  messages(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
  ) {
    return this.partners.patientMessages(
      this.orgId(user),
      patientId,
      this.memberScope(user),
    );
  }

  @Post('patients/:patientId/messages')
  sendMessage(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
    @Body() body: { body?: string },
  ) {
    return this.partners.sendPatientMessage(
      this.orgId(user),
      patientId,
      this.memberScope(user),
      user,
      String(body?.body ?? ''),
    );
  }

  @Get('patients/:patientId/profile')
  profile(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
  ) {
    return this.partners.patientProfile(
      this.orgId(user),
      patientId,
      this.memberScope(user),
    );
  }

  @Get('patients/:patientId/health-trends')
  healthTrends(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
  ) {
    return this.partners.partnerHealthTrends(
      this.orgId(user),
      patientId,
      this.memberScope(user),
    );
  }

  @Get('patients/:patientId/health-actions')
  healthActions(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
    @Query('week') week?: string,
  ) {
    return this.partners.partnerHealthActions(
      this.orgId(user),
      patientId,
      this.memberScope(user),
      week,
    );
  }

  @Get('cgm/status')
  cgmStatus() {
    return this.partners.cgmStatus();
  }

  @Post('patients/:patientId/cgm/drafts')
  cgmDraft(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
    @Body()
    body: { filename?: string; contentBase64?: string; unit?: string },
  ) {
    return this.partners.cgmDraft(
      this.orgId(user),
      patientId,
      this.memberScope(user),
      body,
    );
  }

  @Post('cgm/reports/:id/submit')
  cgmSubmit(
    @Param('id') id: string,
    @Body() body: { comment?: string },
  ) {
    return this.partners.cgmSubmit(id, body?.comment);
  }

  @Get('cgm/reports/:id')
  cgmReport(@Param('id') id: string) {
    return this.partners.cgmReport(id);
  }

  @Get('patients/:patientId/follow-up-guide')
  followUpGuide(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
  ) {
    return this.partners.partnerFollowUpGuide(
      this.orgId(user),
      patientId,
      this.memberScope(user),
    );
  }

  @Get('patients/:patientId/lifestyle')
  lifestyle(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
  ) {
    return this.partners.partnerLifestyle(
      this.orgId(user),
      patientId,
      user,
      this.memberScope(user),
    );
  }

  @Get('engagements')
  engagements(@CurrentUser() user: AuthUser) {
    return this.partners.engagements(
      this.orgId(user),
      this.memberScope(user),
    );
  }

  @Post('engagements')
  createEngagement(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePartnerEngagementDto,
  ) {
    return this.partners.createEngagement(
      this.orgId(user),
      dto,
      user,
      this.memberScope(user),
    );
  }

  @Get('escalations')
  escalations(@CurrentUser() user: AuthUser) {
    return this.partners.escalations(
      this.orgId(user),
      this.memberScope(user),
    );
  }

  @Post('escalations')
  createEscalation(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePartnerEscalationDto,
  ) {
    return this.partners.createEscalation(
      this.orgId(user),
      dto,
      user,
      this.memberScope(user),
    );
  }

  @Get('report/monthly')
  report(@CurrentUser() user: AuthUser, @Query('month') month?: string) {
    return this.partners.monthlyReport(
      this.orgId(user),
      month,
      this.memberScope(user),
    );
  }

  @Get('report/monthly.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="partner-monthly-report.csv"',
  )
  reportCsv(@CurrentUser() user: AuthUser, @Query('month') month?: string) {
    return this.partners.monthlyReportCsv(
      this.orgId(user),
      month,
      this.memberScope(user),
      user,
    );
  }
}
