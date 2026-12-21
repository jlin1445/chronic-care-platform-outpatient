import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { AnalyticsService } from './analytics.service';

@Roles('org_admin', 'region_admin', 'district_admin', 'network_admin', 'city_admin', 'sys_admin', 'auditor', 'dpo')
@Controller('admin/analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('dashboard')
  dashboard(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('disease') disease?: string,
    @Query('orgId') orgId?: string,
  ) {
    return this.analytics.dashboard(user, from, to, disease, orgId);
  }

  @Get('referrals')
  referrals(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
  ) {
    return this.analytics.referralSummary(user, orgId);
  }

  @Get('waist-retest')
  waistRetest(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
  ) {
    return this.analytics.waistRetestSummary(user, orgId);
  }

  @Get('overview')
  overview(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('disease') disease?: string,
    @Query('orgId') orgId?: string,
  ) {
    return this.analytics.overview(user, from, to, disease, orgId);
  }

  @Get('overview.csv')
  async exportCsv(
    @CurrentUser() user: AuthUser,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('disease') disease: string | undefined,
    @Query('orgId') orgId: string | undefined,
    @Query('reason') reason: string | undefined,
    @Res() res: Response,
  ) {
    const csv = await this.analytics.exportCsv(
      user,
      from,
      to,
      disease,
      orgId,
      reason,
    );
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="chronic-overview-${stamp}.csv"`,
    );
    res.send(`\uFEFF${csv}`);
  }
}


