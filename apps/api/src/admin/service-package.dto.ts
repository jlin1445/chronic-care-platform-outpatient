import {
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const SERVICE_BENEFIT_CODES = [
  'basic_followup',
  'health_education',
  'lifestyle',
  'report_review',
  'priority_followup',
  'psych_care',
  'nutrition',
  'exercise',
  'medication_reminder',
  'family_management',
  'partner_service',
  'annual_review',
] as const;

export class CreateServicePackageDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsInt()
  @Min(1)
  @Max(24)
  durationMonths: number;

  @IsArray()
  @IsString({ each: true })
  @IsIn(SERVICE_BENEFIT_CODES, { each: true })
  benefits: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  customLabel?: string;


  @IsOptional()
  @IsObject()
  benefitFrequencies?: Record<string, number>;
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  sortOrder?: number;
}

export class UpdateServicePackageDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24)
  durationMonths?: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @IsIn(SERVICE_BENEFIT_CODES, { each: true })
  benefits?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  customLabel?: string;


  @IsOptional()
  @IsObject()
  benefitFrequencies?: Record<string, number>;
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  sortOrder?: number;
}
