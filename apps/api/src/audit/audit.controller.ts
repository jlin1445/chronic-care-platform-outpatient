import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { AuditScopeService } from './audit-scope.service';

@Roles('org_admin', 'region_admin', 'district_admin', 'network_admin', 'city_admin', 'sys_admin', 'auditor', 'dpo')
@Controller('admin')
export class AuditController {
  constructor(private readonly audit: AuditScopeService) {}

  @Get('audit-logs')
  async list(
    @CurrentUser() user: AuthUser,
    @Query('limit') limit = '100',
  ) {
    const parsed = Number(limit);
    const pageSize = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 1), 500)
      : 100;
    const result = await this.audit.list(user, { limit: pageSize, offset: 0 });
    return result.items;
  }

  @Get('audit-logs/page')
  async page(
    @CurrentUser() user: AuthUser,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '50',
    @Query('q') q?: string,
    @Query('action') action?: string,
    @Query('resourceType') resourceType?: string,
    @Query('actorId') actorId?: string,
    @Query('patientId') patientId?: string,
    @Query('format') format?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('exportOnly') exportOnly?: string,
  ) {
    const parsedPage = Number(page);
    const parsedSize = Number(pageSize);
    const currentPage =
      Number.isFinite(parsedPage) && parsedPage > 0 ? Math.floor(parsedPage) : 1;
    const size =
      Number.isFinite(parsedSize) && parsedSize > 0
        ? Math.min(Math.floor(parsedSize), 200)
        : 50;
    const result = await this.audit.list(user, {
      limit: size,
      offset: (currentPage - 1) * size,
      q: q?.trim() || undefined,
      action: action?.trim() || undefined,
      resourceType: resourceType?.trim() || undefined,
      actorId: actorId?.trim() || undefined,
      patientId: patientId?.trim() || undefined,
      format: format?.trim() || undefined,
      exportOnly: exportOnly === '1',
      from,
      to,
    });
    return {
      items: result.items,
      total: result.total,
      page: currentPage,
      pageSize: size,
    };
  }
}


