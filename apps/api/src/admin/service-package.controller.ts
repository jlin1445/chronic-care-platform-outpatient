import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import {
  CreateServicePackageDto,
  UpdateServicePackageDto,
} from './service-package.dto';
import { ServicePackageService } from './service-package.service';

@Roles('org_admin', 'region_admin', 'sys_admin')
@Controller('admin/service-packages')
export class ServicePackageController {
  constructor(private readonly packages: ServicePackageService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.packages.list(user);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateServicePackageDto) {
    return this.packages.create(user, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateServicePackageDto,
  ) {
    return this.packages.update(user, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.packages.remove(user, id);
  }
}
