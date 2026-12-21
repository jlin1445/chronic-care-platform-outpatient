import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { AuthUser } from '../common/auth.types';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { CreateSharingAgreementDto } from './sharing-agreement.dto';
import { SharingAgreementService } from './sharing-agreement.service';

@Roles('sys_admin')
@Controller('admin/sharing-agreements')
export class SharingAgreementController {
  constructor(private readonly agreements: SharingAgreementService) {}

  @Get()
  list() {
    return this.agreements.list();
  }

  @Post()
  @HttpCode(201)
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateSharingAgreementDto,
  ) {
    return this.agreements.create(user, dto);
  }

  @Post(':id/revoke')
  @HttpCode(201)
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.agreements.revoke(user, id);
  }
}
