import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateReferralDto {
  @IsString()
  toOrgId: string;

  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  reason: string;

  @IsIn(['routine', 'urgent', 'emergency'])
  urgency: 'routine' | 'urgent' | 'emergency';

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  confirmDifferentOrg?: boolean;
}

export class CompleteReferralDto {
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  outcome: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  diagnosis?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  treatment?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  medicationPlan?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  returnPlan?: string;

  @IsOptional()
  @IsDateString()
  followUpAt?: string;
}

export class DeclineReferralDto {
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason: string;
}
