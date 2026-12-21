import {
  Controller,
  Get,
  Param,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { DisplayService } from './display.service';

@Roles(
  'org_admin',
  'network_admin',
  'district_admin',
  'region_admin',
  'city_admin',
  'sys_admin',
  'gp',
  'specialist',
  'health_manager',
)
@Controller('admin/display')
export class DisplayController {
  constructor(private readonly display: DisplayService) {}

  @Get('organizations')
  organizations(@CurrentUser() user: AuthUser) {
    return this.display.organizations(user);
  }

  @Get('overview')
  overview(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.display.overview(user, orgId, from, to);
  }

  @Get('patients/search')
  searchPatients(
    @CurrentUser() user: AuthUser,
    @Query('q') q = '',
    @Query('orgId') orgId?: string,
  ) {
    return this.display.searchPatients(user, q, orgId);
  }

  @Get('patients/:id')
  patientDetail(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('orgId') orgId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.display.patientDetail(user, id, orgId, from, to);
  }
}
