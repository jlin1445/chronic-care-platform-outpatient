import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { AuthUser } from '../common/auth.types';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { IntegrationService } from './integration.service';

@Roles('sys_admin')
@Controller('admin/integration/outbox')
export class IntegrationController {
  constructor(private readonly integration: IntegrationService) {}

  @Get()
  list() {
    return this.integration.list();
  }

  @Post(':id/ack')
  @HttpCode(201)
  ack(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.integration.ack(user, id);
  }
}
