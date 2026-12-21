import {
  Body,
  Controller,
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
  CreatePartnerMemberDto,
  CreatePartnerOrganizationDto,
  CreateServiceAssignmentDto,
  SetPartnerMemberPasswordDto,
  SetPartnerMemberStatusDto,
  SetPartnerOrganizationStatusDto,
  SetServiceAssignmentStatusDto,
} from './partner.dto';
import { PartnerService } from './partner.service';

@Roles('org_admin', 'region_admin', 'district_admin', 'network_admin', 'city_admin', 'sys_admin')
@Controller('admin/partner')
export class PartnerAdminController {
  constructor(private readonly partners: PartnerService) {}

  @Get('organizations')
  organizations() {
    return this.partners.organizations();
  }

  @Post('organizations')
  createOrganization(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePartnerOrganizationDto,
  ) {
    return this.partners.createOrganization(user, dto);
  }

  @Get('organizations/:id/members')
  members(
    @CurrentUser() _user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.partners.members(id);
  }

  @Post('organizations/:id/members')
  createMember(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreatePartnerMemberDto,
  ) {
    return this.partners.createMember(user, id, dto);
  }

  @Post('organizations/:id/members/:memberId/password-reset-code')
  createMemberResetCode(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('memberId') memberId: string,
  ) {
    return this.partners.createMemberResetCode(user, id, memberId);
  }

  @Post('organizations/:id/members/:memberId/password')
  setMemberPassword(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Body() dto: SetPartnerMemberPasswordDto,
  ) {
    return this.partners.setMemberPassword(
      user,
      id,
      memberId,
      dto.password,
    );
  }

  @Post('organizations/:id/members/:memberId/status')
  setMemberStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Body() dto: SetPartnerMemberStatusDto,
  ) {
    return this.partners.setMemberStatus(
      user,
      id,
      memberId,
      dto.status as 'active' | 'disabled',
    );
  }

  @Post('organizations/:id/rotate-key')
  rotateKey(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.partners.rotateKey(user, id);
  }

  @Post('organizations/:id/status')
  setOrganizationStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SetPartnerOrganizationStatusDto,
  ) {
    return this.partners.setOrganizationStatus(user, id, dto);
  }

  @Get('assignments')
  assignments() {
    return this.partners.assignments();
  }

  @Get('report/monthly')
  monthlyReport(
    @Query('partnerOrgId') partnerOrgId?: string,
    @Query('month') month?: string,
  ) {
    return this.partners.adminMonthlyReport(partnerOrgId, month);
  }

  @Get('report/monthly.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="partner-monthly-summary.csv"',
  )
  monthlyReportCsv(
    @CurrentUser() user: AuthUser,
    @Query('partnerOrgId') partnerOrgId?: string,
    @Query('month') month?: string,
  ) {
    return this.partners.adminMonthlyReportCsv(user, partnerOrgId, month);
  }

  @Post('assignments')
  createAssignment(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateServiceAssignmentDto,
  ) {
    return this.partners.createAssignment(user, dto);
  }

  @Post('assignments/:id/status')
  setAssignmentStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SetServiceAssignmentStatusDto,
  ) {
    return this.partners.setAssignmentStatus(user, id, dto);
  }

  @Post('assignments/:id/terminate')
  terminateAssignment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.partners.terminateAssignment(user, id);
  }
}


