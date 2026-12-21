import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { PatientHandoverService } from './patient-handover.service';

@Roles('gp', 'specialist')
@Controller('clinician')
export class PatientHandoverController {
  constructor(private readonly handovers: PatientHandoverService) {}

  @Get('handovers')
  list(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
  ) {
    return this.handovers.list(user, status);
  }

  @Get('handovers/candidates')
  candidates(
    @CurrentUser() user: AuthUser,
    @Query('patientId') patientId?: string,
  ) {
    return this.handovers.candidates(user, String(patientId ?? ''));
  }

  @Post('patients/:id/handovers')
  create(
    @CurrentUser() user: AuthUser,
    @Param('id') patientId: string,
    @Body() body: { toUserId?: string; reason?: string; summary?: string },
  ) {
    return this.handovers.create(user, patientId, body);
  }

  @Post('handovers/:id/accept')
  accept(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.handovers.accept(user, id);
  }

  @Post('handovers/:id/reject')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { reason?: string },
  ) {
    return this.handovers.reject(user, id, body);
  }

  @Post('handovers/:id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.handovers.cancel(user, id);
  }
}