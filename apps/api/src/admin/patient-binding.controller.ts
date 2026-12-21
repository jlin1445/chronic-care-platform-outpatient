import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { PatientBindingService } from './patient-binding.service';
import {
  AssignResponsibilityDto,
  GrantPatientCareAccessDto,
  UpdatePatientAffiliationDto,
  UpdatePatientOrganizationDto,
} from './patient-binding.dto';

@Roles('org_admin', 'region_admin', 'sys_admin')
@Controller('admin/patient-bindings')
export class PatientBindingController {
  constructor(private readonly bindings: PatientBindingService) {}

  @Put(':userId/affiliations')
  updateAffiliations(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: UpdatePatientAffiliationDto,
  ) {
    return this.bindings.updateAffiliations(
      user,
      userId,
      dto.residentOrgId,
      dto.managingOrgId,
    );
  }

  @Get(':userId/responsibility')
  responsibility(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
  ) {
    return this.bindings.responsibility(user, userId);
  }

  @Post(':userId/responsibility')
  assignResponsibility(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: AssignResponsibilityDto,
  ) {
    return this.bindings.assignResponsibility(
      user,
      userId,
      dto.clinicianId,
      dto.reason,
    );
  }

  @Get(':userId/consents')
  listConsents(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
  ) {
    return this.bindings.listConsents(user, userId);
  }

  @Get(':userId/care-access/organizations')
  careAccessOrganizations(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
  ) {
    return this.bindings.careAccessOrganizations(user, userId);
  }

  @Get(':userId/care-access')
  listCareAccess(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
  ) {
    return this.bindings.listCareAccess(user, userId);
  }

  @Post(':userId/care-access')
  grantCareAccess(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: GrantPatientCareAccessDto,
  ) {
    return this.bindings.grantCareAccess(
      user,
      userId,
      dto.organizationId,
      dto.userId,
      dto.dataScopes,
      dto.purpose,
      dto.expiresAt,
      dto.consentReceiptId,
      dto.legacyException,
      dto.legacyReason,
    );
  }

  @Delete(':userId/care-access/:accessId')
  revokeCareAccess(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Param('accessId') accessId: string,
  ) {
    return this.bindings.revokeCareAccess(user, userId, accessId);
  }

  @Put(':userId')
  update(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: UpdatePatientOrganizationDto,
  ) {
    return this.bindings.updateOrganization(
      user,
      userId,
      dto.organizationId,
    );
  }
}

