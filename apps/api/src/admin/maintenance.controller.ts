import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import {
  ArchiveAlertsDto,
  CloseTestAlertsDto,
  RestoreAlertsDto,
  UpdateOrganizationProfileDto,
} from './maintenance.dto';
import { MaintenanceService } from './maintenance.service';

@Roles('org_admin', 'region_admin', 'district_admin', 'network_admin', 'city_admin', 'sys_admin')
@Controller('admin/maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Roles('sys_admin')
  @Get('backup-status')
  backupStatus() {
    return this.maintenance.backupStatus();
  }

  @Roles('sys_admin')
  @Get('archive-preview')
  preview(
    @Query('mode') mode = 'test',
    @Query('days') days = '90',
  ) {
    const parsed = Number(days);
    return this.maintenance.preview(
      mode === 'aged' ? 'aged' : 'test',
      Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 3650) : 90,
    );
  }

  @Roles('sys_admin')
  @Post('archive')
  archive(@CurrentUser() user: AuthUser, @Body() dto: ArchiveAlertsDto) {
    return this.maintenance.archive(user, dto);
  }

  @Roles('sys_admin')
  @Post('test-alerts/close')
  closeTestAlerts(
    @CurrentUser() user: AuthUser,
    @Body() dto: CloseTestAlertsDto,
  ) {
    return this.maintenance.closeTestAlerts(user, dto);
  }

  @Roles('sys_admin')
  @Get('archived')
  archived() {
    return this.maintenance.archived();
  }

  @Roles('sys_admin')
  @Get('configuration')
  configuration() {
    return this.maintenance.configurationOverview();
  }

  @Get('directory')
  directory(@CurrentUser() user: AuthUser) {
    return this.maintenance.directory(user);
  }

  @Put('organizations/:id/profile')
  updateOrganizationProfile(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateOrganizationProfileDto,
  ) {
    return this.maintenance.updateOrganizationProfile(user, id, dto);
  }

  @Post('organizations/:id/profile-changes')
  submitOrganizationProfileChange(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateOrganizationProfileDto,
  ) {
    return this.maintenance.submitOrganizationProfileChange(user, id, dto);
  }

  @Get('organization-favorites')
  listOrganizationFavorites(@CurrentUser() user: AuthUser) {
    return this.maintenance.listOrganizationFavorites(user);
  }

  @Post('organizations/:id/favorite')
  addOrganizationFavorite(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.maintenance.setOrganizationFavorite(user, id, true);
  }

  @Delete('organizations/:id/favorite')
  removeOrganizationFavorite(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.maintenance.setOrganizationFavorite(user, id, false);
  }

  @Get('organization-recent-visits')
  listOrganizationRecentVisits(@CurrentUser() user: AuthUser) {
    return this.maintenance.listOrganizationRecentVisits(user);
  }

  @Post('organizations/:id/visit')
  recordOrganizationVisit(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.maintenance.recordOrganizationVisit(user, id);
  }

  @Delete('organization-recent-visits')
  clearOrganizationRecentVisits(@CurrentUser() user: AuthUser) {
    return this.maintenance.clearOrganizationRecentVisits(user);
  }

  @Delete('organization-recent-visits/:id')
  removeOrganizationRecentVisit(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.maintenance.removeOrganizationRecentVisit(user, id);
  }

  @Get('organization-profile-changes')
  listOrganizationProfileChanges(
    @CurrentUser() user: AuthUser,
    @Query('status') status = 'pending',
  ) {
    return this.maintenance.listOrganizationProfileChanges(user, status);
  }

  @Post('organization-profile-changes/:id/approve')
  approveOrganizationProfileChange(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body('note') note?: string,
  ) {
    return this.maintenance.reviewOrganizationProfileChange(
      user,
      id,
      'approved',
      note,
    );
  }

  @Post('organization-profile-changes/:id/remind')
  remindOrganizationProfileChange(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.maintenance.remindOrganizationProfileChange(user, id);
  }

  @Post('organization-profile-changes/:id/reject')
  rejectOrganizationProfileChange(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body('note') note?: string,
  ) {
    return this.maintenance.reviewOrganizationProfileChange(
      user,
      id,
      'rejected',
      note,
    );
  }

  @Roles('sys_admin')
  @Post('restore')
  restore(@CurrentUser() user: AuthUser, @Body() dto: RestoreAlertsDto) {
    return this.maintenance.restore(user, dto);
  }
}


