import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../common/current-user.decorator';
import { AuthUser } from '../common/auth.types';
import { Roles } from '../common/roles.decorator';
import { LoginAuditService } from './login-audit.service';

@Roles('org_admin', 'region_admin', 'district_admin', 'network_admin', 'city_admin', 'sys_admin', 'auditor', 'dpo')
@Controller('admin/login-events')
export class LoginAuditController {
  constructor(private readonly audit: LoginAuditService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('phone') phone?: string,
    @Query('result') result?: string,
    @Query('days') days?: string,
  ) {
    return this.audit.list(user, { phone, result, days });
  }

  @Get('export.csv')
  async export(
    @CurrentUser() user: AuthUser,
    @Res() response: Response,
    @Query('phone') phone?: string,
    @Query('result') result?: string,
    @Query('days') days?: string,
  ) {
    const csv = await this.audit.exportCsv(user, { phone, result, days });
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      'attachment; filename="login-events.csv"',
    );
    response.send(`\uFEFF${csv}`);
  }
}


