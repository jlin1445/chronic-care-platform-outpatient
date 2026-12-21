import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { PatientTransferService } from '../patient/transfer.service';
import { RejectTransferRequestDto } from '../patient/transfer.dto';
import { AssignTransferFollowUpDto } from './transfer-assign.dto';

@Roles('org_admin', 'region_admin', 'sys_admin')
@Controller('admin/patient-transfer-requests')
export class PatientTransferAdminController {
  constructor(private readonly transfers: PatientTransferService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.transfers.adminList(user);
  }

  @Post('escalate-overdue')
  @Roles('sys_admin')
  escalateOverdue() {
    return this.transfers.escalateOverdue();
  }

  @Post(':id/release')
  release(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.transfers.release(user, id);
  }

  @Post(':id/accept')
  accept(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.transfers.accept(user, id);
  }

  @Post(':id/assign-followup')
  assignFollowUp(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AssignTransferFollowUpDto,
  ) {
    return this.transfers.assignFollowUp(user, id, dto.clinicianId);
  }

  @Post(':id/reject')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RejectTransferRequestDto,
  ) {
    return this.transfers.reject(user, id, dto.reason);
  }
}

