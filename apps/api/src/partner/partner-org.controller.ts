import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { CreateOrgAssignmentDto } from './partner.dto';
import { PartnerService } from './partner.service';

@Roles('health_manager')
@Controller('partner/org')
export class PartnerOrgController {
  constructor(private readonly partners: PartnerService) {}

  private orgId(user: AuthUser): string {
    if (!user.partnerOrgId) {
      throw new ForbiddenException('Partner organization is not bound to this user');
    }
    if (user.partnerRole !== 'admin') {
      throw new ForbiddenException('Partner organization admin role is required');
    }
    return user.partnerOrgId;
  }

  private requestOrgId(user: AuthUser): string {
    if (!user.partnerOrgId) {
      throw new ForbiddenException('Partner organization is not bound to this user');
    }
    return user.partnerOrgId;
  }

  @Get('members')
  members(@CurrentUser() user: AuthUser) {
    return this.partners.members(this.orgId(user));
  }

  @Get('assignments')
  assignments(@CurrentUser() user: AuthUser) {
    return this.partners.assignments(this.orgId(user));
  }

  @Get('requests')
  requests(@CurrentUser() user: AuthUser) {
    return this.partners.orgRequests(this.requestOrgId(user));
  }

  @Post('requests/:id/accept')
  acceptRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { memberId: string },
  ) {
    return this.partners.acceptOrgRequest(
      user,
      this.requestOrgId(user),
      id,
      user.partnerRole === 'admin' ? body.memberId : user.userId,
    );
  }

  @Post('requests/:id/reject')
  rejectRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { reason: string },
  ) {
    return this.partners.rejectOrgRequest(
      user,
      this.requestOrgId(user),
      id,
      body.reason,
    );
  }

  @Post('assignments')
  createAssignment(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateOrgAssignmentDto,
  ) {
    return this.partners.createAssignment(user, {
      ...dto,
      partnerOrgId: this.orgId(user),
    });
  }

  @Post('assignments/:id/status')
  setStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { status: string },
  ) {
    return this.partners.setOrgAssignmentStatus(
      user,
      this.orgId(user),
      id,
      body.status,
    );
  }
}
