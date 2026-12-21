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
import { IsString, MaxLength, MinLength } from 'class-validator';
import { IntegrationService } from './integration.service';

class CreateIntegrationKeyDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;
}

@Roles('sys_admin')
@Controller('admin/integration/keys')
export class IntegrationKeyController {
  constructor(private readonly integration: IntegrationService) {}

  @Get()
  list() {
    return this.integration.listKeys();
  }

  @Post()
  @HttpCode(201)
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateIntegrationKeyDto,
  ) {
    return this.integration.createKey(user, dto.name);
  }

  @Post(':id/revoke')
  @HttpCode(201)
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.integration.revokeKey(user, id);
  }
}
