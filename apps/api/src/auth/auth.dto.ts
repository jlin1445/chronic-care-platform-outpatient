import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { normalizeLoginIdentifier } from '../common/id-number';

export class OtpRequestDto {
  @IsString()
  @Matches(/^1[3-9][0-9]{9}$/, { message: 'phone must be a mainland China mobile number' })
  phone: string;
}

export class ActivatePatientDto {
  @IsString()
  @Matches(/^1[3-9][0-9]{9}$/, {
    message: 'phone must be a mainland China mobile number',
  })
  phone: string;

  @IsString()
  @MinLength(8)
  @MaxLength(8)
  code: string;

  @IsString()
  @MinLength(2)
  @MaxLength(30)
  consentVersion: string;

  @IsString()
  @MinLength(8)
  @MaxLength(64)
  password: string;
}

export class PasswordLoginDto {
  @IsString()
  @Transform(({ value }) => normalizeLoginIdentifier(value))
  @Matches(/^1[3-9][0-9]{9}$|^\d{17}[\dX]$|^\d{15}$|^[A-Za-z0-9._-]{3,64}$/, {
    message: '请输入手机号、身份证号或管理员账号',
  })
  phone: string;

  @IsString()
  @MinLength(8)
  @MaxLength(64)
  password: string;
}

export class AdminSetupDto {
  @IsString()
  @Matches(/^1[3-9][0-9]{9}$/)
  phone: string;

  @IsString()
  @MinLength(8)
  setupToken: string;

  @IsString()
  @MinLength(8)
  @MaxLength(64)
  password: string;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  currentPassword: string;

  @IsString()
  @MinLength(8)
  @MaxLength(64)
  newPassword: string;
}

export class ResetPasswordDto {
  @IsString()
  @Matches(/^1[3-9][0-9]{9}$/)
  phone: string;

  @IsString()
  @MinLength(8)
  @MaxLength(8)
  code: string;

  @IsString()
  @MinLength(8)
  @MaxLength(64)
  newPassword: string;
}

export class OtpVerifyDto {
  @IsString()
  @Matches(/^1[3-9][0-9]{9}$/, { message: 'phone must be a mainland China mobile number' })
  phone: string;

  @IsString()
  @MinLength(4)
  @MaxLength(8)
  code: string;
}


export class PasswordResetRequestDto {
  @IsString()
  @Matches(/^1[3-9][0-9]{9}$/, { message: 'phone must be a mainland China mobile number' })
  phone: string;
}

export class MfaSetupDto {
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  password: string;
}

export class MfaEnableDto {
  @IsString()
  @MinLength(6)
  @MaxLength(20)
  code: string;
}

export class MfaVerifyDto {
  @IsString()
  @MinLength(20)
  @MaxLength(1000)
  challengeToken: string;

  @IsString()
  @MinLength(6)
  @MaxLength(20)
  code: string;
}

export class MfaDisableDto {
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  password: string;

  @IsString()
  @MinLength(6)
  @MaxLength(20)
  code: string;
}

export class MfaRecoveryDto extends MfaDisableDto {}

export class UpdateAccountEmailDto {
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  currentPassword: string;

  @IsEmail()
  @MaxLength(200)
  email: string;
}

export class ChangeAccountPhoneDto {
  @IsString()
  @Matches(/^1[3-9]\d{9}$/, { message: 'phone must be a valid mobile number' })
  phone: string;

  @IsString()
  @MinLength(8)
  @MaxLength(64)
  currentPassword: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  @MaxLength(20)
  code?: string;
}

