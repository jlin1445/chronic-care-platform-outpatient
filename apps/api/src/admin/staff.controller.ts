import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { renderOnCallPdf, renderOnCallXlsx } from './on-call-export';
import {
  CreateOrganizationDto,
  CreateStaffDto,
  ApplyOnCallTemplateDto,
  CopyOrganizationOnCallDto,
  CreateOnCallTemplateDto,
  CreateTenantHolidayDto,
  ImportTenantHolidaysDto,
  SetOrganizationOnCallDto,
  UpdateOnCallTemplateDto,
  UpdateOrganizationOnCallDto,
  UpdateStaffNameDto,
  UpdateStaffOrganizationDto,
  UpdateStaffProfileDto,
  UpdateOrganizationNameDto,
  SetStaffAccessDto,
  SetStaffPasswordDto,
  SyncStaffAccessDto,
  SetStaffStatusDto,
  UpdateStaffEmailDto,
} from './staff.dto';
import { StaffService } from './staff.service';

@Roles('org_admin', 'region_admin', 'district_admin', 'network_admin', 'city_admin', 'sys_admin')
@Controller('admin/staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.staff.list(user);
  }

  @Get('organizations')
  organizations(@CurrentUser() user: AuthUser) {
    return this.staff.organizations(user);
  }

  @Post('organizations')
  createOrganization(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateOrganizationDto,
  ) {
    return this.staff.createOrganization(user, dto);
  }

  @Patch('organizations/:organizationId/name')
  renameOrganization(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
    @Body() dto: UpdateOrganizationNameDto,
  ) {
    return this.staff.renameOrganization(user, organizationId, dto.name);
  }

  @Get('access-onboarding')
  accessOnboarding(@CurrentUser() user: AuthUser) {
    return this.staff.accessOnboarding(user);
  }

  @Get('organizations/:organizationId/on-call')
  organizationOnCall(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
  ) {
    return this.staff.organizationOnCall(user, organizationId);
  }

  @Put('organizations/:organizationId/on-call')
  setOrganizationOnCall(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
    @Body() dto: SetOrganizationOnCallDto,
  ) {
    return this.staff.setOrganizationOnCall(user, organizationId, dto);
  }

  @Post('organizations/:organizationId/on-call')
  addOrganizationOnCall(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
    @Body() dto: SetOrganizationOnCallDto,
  ) {
    return this.staff.addOrganizationOnCall(user, organizationId, dto);
  }

  @Get('organizations/:organizationId/on-call/export')
  async exportOrganizationOnCall(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
    @Query('format') format: string | undefined,
    @Query('weekStart') weekStart: string | undefined,
    @Res() res: Response,
  ) {
    const data = await this.staff.onCallExportData(
      user,
      organizationId,
      weekStart,
    );
    const stamp = new Date().toISOString().slice(0, 10);
    await this.staff.auditOnCallExport(
      user,
      organizationId,
      format === 'xlsx' ? 'xlsx' : 'pdf',
      weekStart,
      data.shifts.length,
    );
    if (format === 'xlsx') {
      const buffer = renderOnCallXlsx(data);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="on-call-${stamp}.xlsx"`,
      );
      res.send(buffer);
      return;
    }
    const buffer = await renderOnCallPdf(data);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="on-call-${stamp}.pdf"`,
    );
    res.send(buffer);
  }

  @Get('holidays')
  listTenantHolidays(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.staff.listTenantHolidays(user, from, to);
  }

  @Post('holidays')
  addTenantHoliday(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateTenantHolidayDto,
  ) {
    return this.staff.addTenantHoliday(user, dto);
  }

  @Post('holidays/import-preview')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  previewHolidayFile(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('CSV/Excel file is required');
    return this.staff.previewHolidayFile(
      user,
      file.buffer,
      file.originalname,
    );
  }

  @Post('holidays/import-file')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  importHolidayFile(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('CSV/Excel file is required');
    return this.staff.importHolidayFile(
      user,
      file.buffer,
      file.originalname,
    );
  }

  @Post('holidays/import')
  importTenantHolidays(
    @CurrentUser() user: AuthUser,
    @Body() dto: ImportTenantHolidaysDto,
  ) {
    return this.staff.importTenantHolidays(user, dto.items);
  }

  @Delete('holidays/:id')
  deleteTenantHoliday(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.staff.deleteTenantHoliday(user, id);
  }

  @Get('organizations/:organizationId/logo')
  async getOrganizationLogo(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
    @Res() res: Response,
  ) {
    const branding = await this.staff.getOrganizationLogo(user, organizationId);
    if (!branding) throw new NotFoundException('Logo not found');
    res.setHeader('Content-Type', branding.mimeType);
    res.setHeader('Cache-Control', 'no-store');
    res.send(branding.logo);
  }

  @Post('organizations/:organizationId/logo')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 1024 * 1024 } }),
  )
  uploadOrganizationLogo(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('Logo file is required');
    return this.staff.setOrganizationLogo(
      user,
      organizationId,
      file.buffer,
      file.mimetype,
    );
  }

  @Delete('organizations/:organizationId/logo')
  deleteOrganizationLogo(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
  ) {
    return this.staff.deleteOrganizationLogo(user, organizationId);
  }

  @Get('on-call-templates')
  listOnCallTemplates(@CurrentUser() user: AuthUser) {
    return this.staff.listOnCallTemplates(user);
  }

  @Post('on-call-templates')
  createOnCallTemplate(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateOnCallTemplateDto,
  ) {
    return this.staff.createOnCallTemplate(
      user,
      dto.sourceOrganizationId,
      dto.name,
    );
  }

  @Put('on-call-templates/:id')
  updateOnCallTemplate(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateOnCallTemplateDto,
  ) {
    return this.staff.updateOnCallTemplate(user, id, dto);
  }

  @Delete('on-call-templates/:id')
  deleteOnCallTemplate(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.staff.deleteOnCallTemplate(user, id);
  }

  @Post('organizations/:organizationId/on-call/apply-template')
  applyOnCallTemplate(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
    @Body() dto: ApplyOnCallTemplateDto,
  ) {
    return this.staff.applyOnCallTemplate(
      user,
      organizationId,
      dto.templateId,
      dto.mappings,
    );
  }

  @Post('organizations/:organizationId/on-call/copy')
  copyOrganizationOnCall(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
    @Body() dto: CopyOrganizationOnCallDto,
  ) {
    return this.staff.copyOrganizationOnCall(
      user,
      organizationId,
      dto.targetOrganizationId,
      dto.mappings,
    );
  }

  @Put('organizations/:organizationId/on-call/:id')
  updateOrganizationOnCall(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
    @Param('id') id: string,
    @Body() dto: UpdateOrganizationOnCallDto,
  ) {
    return this.staff.updateOrganizationOnCall(
      user,
      organizationId,
      id,
      dto,
    );
  }

  @Delete('organizations/:organizationId/on-call/:id')
  deleteOrganizationOnCall(
    @CurrentUser() user: AuthUser,
    @Param('organizationId') organizationId: string,
    @Param('id') id: string,
  ) {
    return this.staff.deleteOrganizationOnCall(user, organizationId, id);
  }

  @Get(':id/profile')
  profile(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.staff.profile(user, id);
  }

  @Put(':id/profile')
  updateProfile(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateStaffProfileDto,
  ) {
    return this.staff.updateProfile(user, id, dto);
  }

  @Put(':id/name')
  updateName(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateStaffNameDto,
  ) {
    return this.staff.updateName(user, id, dto.name);
  }

  @Put(':id/organization')
  updateOrganization(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateStaffOrganizationDto,
  ) {
    return this.staff.updateOrganization(user, id, dto.organizationId);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateStaffDto) {
    return this.staff.create(user, dto);
  }

  @Post(':id/email')
  updateEmail(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateStaffEmailDto,
  ) {
    return this.staff.updateEmail(user, id, dto.email);
  }

  @Post(':id/password-reset-code')
  generatePasswordResetCode(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.staff.generatePasswordResetCode(user, id);
  }

  @Post(':id/password')
  setPassword(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SetStaffPasswordDto,
  ) {
    return this.staff.setPassword(user, id, dto.password);
  }

  @Post(':id/access-sync')
  syncAccess(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SyncStaffAccessDto,
  ) {
    return this.staff.syncAccess(user, id, dto.action);
  }

  @Post(':id/access-status')
  setAccessStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SetStaffAccessDto,
  ) {
    return this.staff.setAccessStatus(user, id, dto.status, dto.note);
  }

  @Post(':id/mfa-reset')
  @Roles('sys_admin')
  resetMfa(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.staff.resetMfa(user, id);
  }

  @Post(':id/status')
  setStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SetStaffStatusDto,
  ) {
    return this.staff.setStatus(user, id, dto.status);
  }
}


