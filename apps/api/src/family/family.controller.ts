import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { FamilyService } from './family.service';

@Roles('patient')
@Controller('me/family')
export class FamilyController {
  constructor(private readonly family: FamilyService) {}

  @Get()
  status(@CurrentUser() user: AuthUser) {
    return this.family.status(user);
  }

  @Get('overview')
  overview(@CurrentUser() user: AuthUser) {
    return this.family.overview(user);
  }

  @Get('weekly-report')
  weeklyReport(@CurrentUser() user: AuthUser) {
    return this.family.weeklyReport(user);
  }

  @Get('tasks/suggestions')
  taskSuggestions(
    @CurrentUser() user: AuthUser,
    @Query('days') days?: string,
  ) {
    return this.family.listCareTaskSuggestions(
      user,
      days === undefined ? 30 : Number(days),
    );
  }

  @Get('tasks')
  tasks(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
  ) {
    return this.family.listCareTasks(user, status);
  }

  @Post('tasks')
  createTask(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      patientId?: string;
      assignedToPatientId?: string;
      type?: string;
      sourceType?: string;
      sourceId?: string;
      title?: string;
      note?: string;
      dueAt?: string;
    },
  ) {
    return this.family.createCareTask(user, {
      patientId: String(body?.patientId ?? ''),
      assignedToPatientId: String(body?.assignedToPatientId ?? ''),
      type: String(body?.type ?? ''),
      sourceType: body?.sourceType,
      sourceId: body?.sourceId,
      title: String(body?.title ?? ''),
      note: body?.note,
      dueAt: body?.dueAt,
    });
  }

  @Patch('tasks/:id')
  updateTask(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { status?: string; note?: string },
  ) {
    return this.family.updateCareTask(user, id, {
      status: body?.status,
      note: body?.note,
    });
  }

  @Get('alerts')
  alerts(
    @CurrentUser() user: AuthUser,
    @Query('days') days?: string,
  ) {
    return this.family.listFamilyAlerts(
      user,
      days === undefined ? 7 : Number(days),
    );
  }

  @Post('alerts/:alertId/respond')
  respondToAlert(
    @CurrentUser() user: AuthUser,
    @Param('alertId') alertId: string,
    @Body() body: { action?: string },
  ) {
    return this.family.respondToFamilyAlert(user, alertId, body?.action);
  }

  @Post('members/:patientId/measurements')
  createProxyMeasurement(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
    @Body()
    body: {
      type: 'blood_pressure' | 'glucose' | 'weight' | 'spo2' | 'symptom' | 'other';
      measuredAt: string;
      values: Record<string, unknown>;
      context?: Record<string, unknown>;
      clientRequestId?: string;
    },
  ) {
    return this.family.createProxyMeasurement(user, patientId, body);
  }

  @Get('members/:patientId/timeline')
  memberTimeline(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
    @Query('days') days?: string,
  ) {
    return this.family.memberTimeline(
      user,
      patientId,
      days === undefined ? 90 : Number(days),
    );
  }

  @Post('application')
  apply(@CurrentUser() user: AuthUser) {
    return this.family.apply(user);
  }

  @Patch('sharing')
  updateSharing(
    @CurrentUser() user: AuthUser,
    @Body() body: { shareHealth?: boolean },
  ) {
    return this.family.updateSharing(user, body?.shareHealth !== false);
  }

  @Patch('preferences')
  updatePreferences(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      shareHealth?: boolean;
      weeklyReportEnabled?: boolean;
      quietHoursEnabled?: boolean;
      quietStart?: string;
      quietEnd?: string;
    },
  ) {
    return this.family.updatePreferences(user, {
      shareHealth: body?.shareHealth,
      weeklyReportEnabled: body?.weeklyReportEnabled,
      quietHoursEnabled: body?.quietHoursEnabled,
      quietStart: body?.quietStart,
      quietEnd: body?.quietEnd,
    });
  }

  @Post('members')
  addMember(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      name?: string;
      idNumber?: string;
      relationship?: string;
      sex?: string;
      birthDate?: string;
      managementCategories?: string[];
    },
  ) {
    return this.family.addMember(user, {
      name: String(body?.name ?? ''),
      idNumber: String(body?.idNumber ?? ''),
      relationship: String(body?.relationship ?? ''),
      sex: body?.sex,
      birthDate: body?.birthDate,
      managementCategories: Array.isArray(body?.managementCategories)
        ? body.managementCategories.map(String)
        : undefined,
    });
  }

  @Post('members/:id/encourage')
  encourage(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.family.encourage(user, id);
  }

  @Delete('members/:id')
  removeMember(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.family.removeMember(user, id);
  }
}

@Roles('org_admin', 'region_admin', 'sys_admin')
@Controller('admin/family-applications')
export class AdminFamilyController {
  constructor(private readonly family: FamilyService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('status') status = 'pending') {
    return this.family.adminList(user, status);
  }

  @Post(':id/review')
  review(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { approve?: boolean; reason?: string },
  ) {
    return this.family.adminReview(user, id, {
      approve: Boolean(body?.approve),
      reason: body?.reason,
    });
  }
}
