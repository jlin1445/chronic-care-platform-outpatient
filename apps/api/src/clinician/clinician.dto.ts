import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class AckAlertDto {
  @IsString()
  @IsIn(['contact_patient', 'recheck', 'same_day_visit', 'emergency', 'medication_review'])
  action: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class PatientTargetsDto {
  @IsOptional()
  @IsNumber()
  @Min(0.5)
  @Max(5)
  ldlTarget?: number;

  @IsOptional()
  @IsNumber()
  @Min(100)
  @Max(1000)
  uricAcidTarget?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class SnoozeAlertDto {
  @IsInt()
  @Min(1)
  @Max(30)
  days: number;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

export class UnsnoozeAlertDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

export class CloseAlertDto {
  @IsString()
  @IsIn(['resolved', 'referred', 'patient_declined', 'unable_to_contact', 'false_positive'])
  disposition: string;

  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  note: string;
}

export class EscalateAlertDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason: string;
}

export class CompleteFollowUpAlertDto {
  @IsString()
  @IsIn(['phone', 'video', 'clinic', 'home', 'message'])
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

export class CreatePartnerServiceRequestDto {
  @IsString()
  partnerOrgId: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(5)
  @IsIn(['lifestyle', 'education', 'follow_up'], { each: true })
  scopes: string[];

  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  note: string;
}

export class CancelPartnerRequestDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason: string;
}

export class ResolvePartnerEscalationDto {
  @IsString()
  @IsIn(['contacted', 'follow_up', 'no_action'])
  disposition: string;

  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  note: string;

  @IsOptional()
  @IsString()
  @IsIn(['phone', 'video', 'clinic', 'home', 'message'])
  followUpType?: string;

  @IsOptional()
  @IsISO8601()
  scheduledAt?: string;
}

export class CreateFollowUpDto {
  @IsString()
  @IsIn(['phone', 'video', 'clinic', 'home', 'message'])
  type: string;

  @IsOptional()
  @IsISO8601()
  scheduledAt?: string;

  @IsOptional()
  @IsISO8601()
  completedAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  channel?: string;

  @IsOptional()
  @IsString()
  @IsIn(['completed', 'declined', 'unable_to_contact'])
  outcome?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  assessment?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  planChanges?: string;

  @IsOptional()
  @IsISO8601()
  nextAt?: string;
}
