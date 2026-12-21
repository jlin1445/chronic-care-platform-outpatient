import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { PatientExportApprovalService } from './patient-export-approval.service';

@Roles('org_admin', 'region_admin', 'sys_admin')
@Controller('admin/export-requests')
export class PatientExportApprovalController {
  constructor(private readonly approvals: PatientExportApprovalService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    return this.approvals.list(user, status);
  }

  @Post(':id/approve')
  approve(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { note?: string },
  ) {
    return this.approvals.review(user, id, 'approved', body?.note);
  }

  @Post(':id/reject')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { note?: string },
  ) {
    return this.approvals.review(user, id, 'rejected', body?.note);
  }
}
