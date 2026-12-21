import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { AuthUser } from '../common/auth.types';
import { AuthService } from './auth.service';
import {
  ChangeAccountPhoneDto,
  ChangePasswordDto,
  MfaDisableDto,
  MfaEnableDto,
  MfaRecoveryDto,
  MfaSetupDto,
  UpdateAccountEmailDto,
} from './auth.dto';

@Controller('account')
export class AccountController {
  constructor(private readonly auth: AuthService) {}

  @Get('profile')
  profile(@CurrentUser() user: AuthUser) {
    return this.auth.accountProfile(user.userId);
  }

  @Post('email')
  @HttpCode(201)
  updateEmail(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateAccountEmailDto,
  ) {
    return this.auth.updateAccountEmail(
      user.userId,
      dto.currentPassword,
      dto.email,
    );
  }

  @Post('phone')
  @HttpCode(201)
  changePhone(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangeAccountPhoneDto,
  ) {
    return this.auth.changeAccountPhone(
      user.userId,
      dto.phone,
      dto.currentPassword,
      dto.code,
    );
  }

  @Post('logout-all')
  @HttpCode(201)
  logoutAll(@CurrentUser() user: AuthUser) {
    return this.auth.revokeSessions(user.userId);
  }

  @Post('password')
  @HttpCode(201)
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.auth.changePassword(
      user.userId,
      dto.currentPassword,
      dto.newPassword,
    );
  }

  @Post('mfa/setup')
  @HttpCode(201)
  setupMfa(@CurrentUser() user: AuthUser, @Body() dto: MfaSetupDto) {
    return this.auth.setupMfa(user.userId, dto.password);
  }

  @Post('mfa/enable')
  @HttpCode(201)
  enableMfa(@CurrentUser() user: AuthUser, @Body() dto: MfaEnableDto) {
    return this.auth.enableMfa(user.userId, dto.code);
  }

  @Post('mfa/disable')
  @HttpCode(201)
  disableMfa(@CurrentUser() user: AuthUser, @Body() dto: MfaDisableDto) {
    return this.auth.disableMfa(user.userId, dto.password, dto.code);
  }

  @Post('mfa/recovery-codes')
  @HttpCode(201)
  regenerateRecoveryCodes(
    @CurrentUser() user: AuthUser,
    @Body() dto: MfaRecoveryDto,
  ) {
    return this.auth.regenerateMfaRecoveryCodes(
      user.userId,
      dto.password,
      dto.code,
    );
  }
}
