import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import {
  CreatePatientInviteDto,
  PathwayPreviewDto,
  UpdateFamilyMemberDto,
  UpdatePatientBasicDto,
} from './patient-invite.dto';
import { PatientInviteService } from './patient-invite.service';

@Roles('org_admin', 'region_admin', 'sys_admin')
@Controller('admin/patient-invites')
export class PatientInviteController {
  constructor(private readonly invites: PatientInviteService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.invites.list(user);
  }

  @Get('organizations')
  organizations(@CurrentUser() user: AuthUser) {
    return this.invites.organizations(user);
  }

  @Post('pathway-preview')
  previewPathway(@Body() dto: PathwayPreviewDto) {
    return this.invites.previewPathway(dto);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePatientInviteDto,
  ) {
    return this.invites.create(user, dto);
  }

  @Post('import')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  importExcel(
    @CurrentUser() user: AuthUser,
    @Body('organizationId') organizationId: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('Excel file is required');
    if (!organizationId) {
      throw new BadRequestException('organizationId is required');
    }
    return this.invites.importExcel(user, organizationId, file.buffer);
  }

  @Post(':id/reissue')
  reissue(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.invites.reissue(user, id);
  }

  @Post(':id/revoke')
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.invites.revoke(user, id);
  }

  @Get('password-reset-requests')
  passwordResetRequests(@CurrentUser() user: AuthUser) {
    return this.invites.passwordResetRequests(user);
  }

  @Post('patients/:patientId/password-reset-approve')
  approvePasswordReset(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
  ) {
    return this.invites.approvePasswordReset(user, patientId);
  }

  @Get('patients/lookup')
  lookupPatient(
    @CurrentUser() user: AuthUser,
    @Query('phone') phone: string,
  ) {
    return this.invites.lookupPatientByPhone(user, phone);
  }

  @Get('patients/:patientId/family-member')
  familyMember(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
  ) {
    return this.invites.familyMemberProfile(user, patientId);
  }

  @Patch('patients/:patientId/family-member')
  updateFamilyMember(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
    @Body() dto: UpdateFamilyMemberDto,
  ) {
    return this.invites.updateFamilyMemberProfile(user, patientId, dto);
  }

  @Get('patients/:patientId/profile')
  patientProfile(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
  ) {
    return this.invites.patientProfile(user, patientId);
  }

  @Patch('patients/:patientId/profile')
  updatePatientProfile(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
    @Body() dto: UpdatePatientBasicDto,
  ) {
    return this.invites.updatePatientProfile(user, patientId, dto);
  }

  @Post('patients/:patientId/password-reset')
  resetPassword(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
  ) {
    return this.invites.resetPatientPassword(user, patientId);
  }
}


