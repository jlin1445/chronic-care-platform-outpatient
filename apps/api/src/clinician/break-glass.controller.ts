import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
} from '@nestjs/common';
import { AuthUser } from '../common/auth.types';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { ClinicianService } from './clinician.service';
import { CreateBreakGlassDto } from './break-glass.dto';

@Roles('gp', 'specialist')
@Controller('clinician/break-glass')
export class BreakGlassController {
  constructor(private readonly clinician: ClinicianService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBreakGlassDto) {
    return this.clinician.createBreakGlass(
      user,
      dto.patientId,
      dto.reason,
      dto.minutes ?? 60,
    );
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.clinician.listBreakGlass(user);
  }

  @Delete(':id')
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clinician.revokeBreakGlass(user, id);
  }
}
