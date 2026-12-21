import { Body, Controller, Get, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AuthUser } from '../common/auth.types';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { KnowledgeService } from './knowledge.service';

@Roles('patient')
@Controller('me/education')
export class PatientEducationController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @Get('recommendations')
  recommendations(@CurrentUser() user: AuthUser) {
    return this.knowledge.patientEducation(user);
  }

  @Get('lifestyle-advice')
  lifestyleAdvice(@CurrentUser() user: AuthUser) {
    return this.knowledge.patientLifestyleAdvice(user);
  }

  @Get('diet-plan/pdf')
  async dietPlanPdf(
    @CurrentUser() user: AuthUser,
    @Res() response: Response,
  ) {
    const buffer = await this.knowledge.patientDietPlanPdf(user);
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader(
      'Content-Disposition',
      'attachment; filename="diet-plan.pdf"',
    );
    response.send(buffer);
  }

  @Post('feedback')
  feedback(
    @CurrentUser() user: AuthUser,
    @Body()
    body: { cardId?: string; helpful?: boolean; note?: string },
  ) {
    return this.knowledge.recordPatientEducationFeedback(
      user,
      String(body?.cardId ?? ''),
      Boolean(body?.helpful),
      body?.note,
    );
  }
}
