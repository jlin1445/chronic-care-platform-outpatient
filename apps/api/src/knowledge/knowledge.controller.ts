import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthUser } from '../common/auth.types';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { PatientScopeGuard } from '../clinician/patient-scope.guard';
import { KnowledgeService } from './knowledge.service';

const SCENES = new Set([
  'patient360',
  'alert',
  'care_plan',
  'patient_education',
]);

@Roles('gp', 'specialist')
@Controller('clinician/knowledge')
export class KnowledgeController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @Get('search')
  search(
    @Query('q') q?: string,
    @Query('disease') disease?: string,
    @Query('section') section?: string,
    @Query('limit') limit?: string,
  ) {
    if (!q?.trim()) throw new BadRequestException('检索关键词不能为空');
    return this.knowledge.search(
      q.trim(),
      disease?.trim() || undefined,
      section?.trim() || undefined,
      this.parseLimit(limit),
    );
  }

  @Get('entries/:id')
  entry(@Param('id') id: string) {
    return this.knowledge.entry(id);
  }

  @Post('patients/:id/care-plan/draft')
  @UseGuards(PatientScopeGuard)
  async carePlanDraft(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return { data: await this.knowledge.carePlanDraft(user, id) };
  }

  @Get('pending-lab-reviews')
  pendingLabReviews(
    @CurrentUser() user: AuthUser,
    @Query('q') q?: string,
    @Query('gapId') gapId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.knowledge.pendingLabReviews(user, {
      q,
      gapId,
      page: Number(page) || 1,
      pageSize: Number(pageSize) || 10,
    });
  }

  @Get('education-feedback/summary')
  educationFeedbackSummary(@CurrentUser() user: AuthUser) {
    return this.knowledge.educationFeedbackSummary(user);
  }

  @Get('patients/:id/care-gap-tasks/:taskId')
  @UseGuards(PatientScopeGuard)
  careGapTaskDetail(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('taskId') taskId: string,
  ) {
    return this.knowledge.careGapTaskDetail(user, id, taskId);
  }

  @Post('patients/:id/care-gap-tasks/:taskId/close')
  @UseGuards(PatientScopeGuard)
  closeCareGapTask(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('taskId') taskId: string,
    @Body() body: { note?: string },
  ) {
    return this.knowledge.closeCareGapTask(user, id, taskId, body?.note);
  }

  @Post('patients/:id/care-gap-tasks/:taskId/reopen')
  @UseGuards(PatientScopeGuard)
  reopenCareGapTask(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('taskId') taskId: string,
    @Body() body: { reason?: string },
  ) {
    return this.knowledge.reopenCareGapTask(user, id, taskId, body?.reason);
  }

  @Post('patients/:id/care-gaps/:gapId/task')
  @UseGuards(PatientScopeGuard)
  createCareGapTask(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('gapId') gapId: string,
    @Body() body: { scheduledAt?: string },
  ) {
    return this.knowledge.createCareGapTask(user, id, gapId, body?.scheduledAt);
  }

  @Post('patients/:id/nutrition-draft')
  nutritionDraft(
    @CurrentUser() user: AuthUser,
    @Param('id') patientId: string,
  ) {
    return this.knowledge.nutritionDraft(user, patientId);
  }

  @Get('patients/:id/care-gaps')
  @UseGuards(PatientScopeGuard)
  careGaps(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.knowledge.careGaps(user, id);
  }

  @Get('patients/:id/education-feedback')
  @UseGuards(PatientScopeGuard)
  educationFeedback(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.knowledge.educationFeedback(user, id);
  }

  @Get('patients/:id/context')
  @UseGuards(PatientScopeGuard)
  context(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('scene') scene?: string,
    @Query('limit') limit?: string,
  ) {
    const normalized = scene?.trim() || 'patient360';
    if (!SCENES.has(normalized)) {
      throw new BadRequestException(
        'scene 仅支持 patient360 / alert / care_plan / patient_education',
      );
    }
    return this.knowledge.contextForPatient(
      user,
      id,
      normalized,
      this.parseLimit(limit),
    );
  }

  private parseLimit(value?: string): number {
    const parsed = Number(value ?? 10);
    if (!Number.isInteger(parsed)) return 10;
    return Math.max(1, Math.min(parsed, 30));
  }
}
