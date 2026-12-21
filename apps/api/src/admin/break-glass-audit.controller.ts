import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { AuthUser } from '../common/auth.types';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { BreakGlassAuditService } from './break-glass-audit.service';

@Roles('org_admin', 'region_admin', 'sys_admin')
@Controller('admin/break-glass')
export class BreakGlassAuditController {
  constructor(private readonly audit: BreakGlassAuditService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('risk') risk?: string,
    @Query('q') q?: string,
  ) {
    return this.audit.list(user, { status, risk, q });
  }

  @Get('summary')
  @Roles(
    'org_admin',
    'region_admin',
    'sys_admin',
    'city_admin',
    'district_admin',
    'network_admin',
  )
  summary(@CurrentUser() user: AuthUser) {
    return this.audit.summary(user);
  }

  @Get('incidents')
  incidents(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('risk') risk?: string,
  ) {
    return this.audit.listIncidents(user, { status, risk });
  }

  @Get('incidents/summary')
  @Roles(
    'org_admin',
    'region_admin',
    'sys_admin',
    'city_admin',
    'district_admin',
    'network_admin',
  )
  incidentSummary(@CurrentUser() user: AuthUser) {
    return this.audit.incidentSummary(user);
  }

  @Post('incidents/escalate-overdue')
  @Roles('sys_admin')
  escalateOverdue(@CurrentUser() user: AuthUser) {
    return this.audit.escalateOverdue(user);
  }

  @Post('incidents/:id/acknowledge')
  acknowledge(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.audit.acknowledgeIncident(user, id);
  }

  @Post('incidents/:id/resolve')
  resolve(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body('note') note: string,
  ) {
    return this.audit.resolveIncident(user, id, note);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.audit.get(user, id);
  }
}
