import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { PatientActivationService } from './patient-activation.service';
import {
  ActivatePatientDto,
  AdminSetupDto,
  MfaVerifyDto,
  OtpRequestDto,
  OtpVerifyDto,
  PasswordLoginDto,
  PasswordResetRequestDto,
  ResetPasswordDto,
} from './auth.dto';
import { Public } from '../common/public.decorator';

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly activation: PatientActivationService,
  ) {}

  @Post('refresh')
  @HttpCode(200)
  refresh(@Req() req: Request) {
    const header = req.headers.authorization ?? '';
    if (!header.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing bearer token');
    }
    return this.auth.refreshSession(header.slice(7));
  }

  @Post('otp/request')
  @HttpCode(202)
  requestOtp(@Body() dto: OtpRequestDto) {
    return this.auth.requestOtp(dto.phone);
  }

  @Post('patient/activate')
  @HttpCode(201)
  activatePatient(@Body() dto: ActivatePatientDto) {
    return this.activation.activate(dto);
  }

  @Post('password/login')
  @HttpCode(200)
  passwordLogin(@Body() dto: PasswordLoginDto, @Req() req: Request) {
    return this.auth.loginWithPassword(dto.phone, dto.password, {
      ip: this.clientIp(req),
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('mfa/verify')
  @HttpCode(200)
  verifyMfa(@Body() dto: MfaVerifyDto, @Req() req: Request) {
    return this.auth.verifyMfaLogin(dto.challengeToken, dto.code, {
      ip: this.clientIp(req),
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('admin/setup')
  @HttpCode(201)
  setupAdmin(@Body() dto: AdminSetupDto) {
    return this.auth.setupAdminPassword(
      dto.phone,
      dto.setupToken,
      dto.password,
    );
  }

  @Post('partner/reset-password')
  @HttpCode(200)
  resetPartnerPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.phone, dto.code, dto.newPassword);
  }

  @Post('staff/reset-password')
  @HttpCode(200)
  resetStaffPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.phone, dto.code, dto.newPassword);
  }

  @Post('patient/password-reset-request')
  @HttpCode(200)
  requestPatientPasswordReset(@Body() dto: PasswordResetRequestDto) {
    return this.auth.requestPatientPasswordReset(dto.phone);
  }

  @Post('patient/reset-password')
  @HttpCode(200)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.phone, dto.code, dto.newPassword);
  }

  @Post('otp/verify')
  @HttpCode(200)
  verifyOtp(@Body() dto: OtpVerifyDto, @Req() req: Request) {
    return this.auth.verifyOtp(dto.phone, dto.code, {
      ip: this.clientIp(req),
      userAgent: req.headers['user-agent'],
    });
  }

  private clientIp(req: Request): string | undefined {
    const cloudflare = req.headers['cf-connecting-ip'];
    if (typeof cloudflare === 'string' && cloudflare.trim()) {
      return cloudflare.trim().slice(0, 64);
    }
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim().slice(0, 64);
    }
    return req.ip?.slice(0, 64);
  }
}
