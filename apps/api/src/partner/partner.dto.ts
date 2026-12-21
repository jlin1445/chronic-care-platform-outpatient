import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreatePartnerOrganizationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name: string;
}

export class CreatePartnerEngagementDto {
  @IsString()
  patientId: string;

  @IsString()
  @IsIn(['call', 'message', 'education', 'psych'])
  type: string;

  @IsString()
  @IsIn(['completed', 'declined', 'unable_to_contact'])
  outcome: string;

  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  note: string;

  @IsOptional()
  @IsISO8601()
  nextAt?: string;
}

export class CreatePartnerEscalationDto {
  @IsString()
  patientId: string;

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  reason: string;

  @IsString()
  @IsIn(['routine', 'urgent'])
  urgency: string;

  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  note: string;
}

export class CreatePartnerMemberDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsString()
  @Matches(/^1[3-9]\d{9}$/)
  phone: string;

  @IsString()
  @IsIn(['admin', 'health_manager'])
  partnerRole: string;

  @IsString()
  @MinLength(8)
  @MaxLength(64)
  password: string;
}

export class SetPartnerMemberPasswordDto {
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  password: string;
}

export class SetPartnerMemberStatusDto {
  @IsString()
  @IsIn(['active', 'disabled'])
  status: string;
}

export class SetPartnerOrganizationStatusDto {
  @IsString()
  @IsIn(['active', 'disabled'])
  status: string;
}

export class SetServiceAssignmentStatusDto {
  @IsString()
  @IsIn(['active', 'paused', 'terminated'])
  status: string;
}

export class CreateOrgAssignmentDto {
  @IsString()
  patientId: string;

  @IsOptional()
  @IsString()
  memberId?: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(5)
  @IsIn(['lifestyle', 'education', 'follow_up'], { each: true })
  scopes: string[];

  @IsOptional()
  @IsISO8601()
  startsAt?: string;

  @IsOptional()
  @IsISO8601()
  endsAt?: string;
}

export class CreateServiceAssignmentDto {
  @IsString()
  patientId: string;

  @IsString()
  partnerOrgId: string;

  @IsOptional()
  @IsString()
  memberId?: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(5)
  @IsIn(['lifestyle', 'education', 'follow_up'], { each: true })
  scopes: string[];

  @IsOptional()
  @IsISO8601()
  startsAt?: string;

  @IsOptional()
  @IsISO8601()
  endsAt?: string;
}
