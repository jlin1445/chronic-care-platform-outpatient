import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { normalizeIdNumber } from '../common/id-number';

export const INVITE_DISEASES = [
  'HTN',
  'T2DM',
  'dyslipidemia',
  'CKD',
  'coronary_heart_disease',
  'stroke',
  'copd',
  'heart_failure',
  'atrial_fibrillation',
  'hyperuricemia',
  'osteoporosis',
  'fatty_liver',
  'asthma',
  'thyroid_disease',
  'cognitive_impairment',
  'depression',
  'rheumatoid_arthritis',
  'obesity',
  'sleep_apnea',
  'peripheral_artery_disease',
];

const MANAGEMENT_CATEGORY_VALUES = [
  'hypertension',
  'diabetes',
  'dyslipidemia',
  'hyperuricemia',
  'obesity',
  'suboptimal_health',
  'health_management',
];

export class CreatePatientInviteDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsString()
  @Matches(/^1[3-9]\d{9}$/)
  phone: string;

  @IsString()
  organizationId: string;

  @IsArray()
  @ArrayMaxSize(20)
  @IsIn(INVITE_DISEASES, { each: true })
  diseases: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  characteristics?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(7)
  @IsString({ each: true })
  @IsIn(
    MANAGEMENT_CATEGORY_VALUES,
    { each: true },
  )
  managementCategories?: string[];

  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @IsOptional()
  @IsIn(['male', 'female', 'other', 'unknown'])
  sex?: string;

  @IsOptional()
  @IsString()
  @Transform(({ value }) => normalizeIdNumber(value))
  @Matches(/^\d{17}[\dX]$|^\d{15}$/, {
    message: '身份证号需为 18 位（末位可为 X）或 15 位',
  })
  idNumber?: string;

  @IsOptional()
  @IsIn(['free', 'paid'])
  serviceTier?: 'free' | 'paid';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  servicePackageId?: string;

  @IsOptional()
  @IsInt()
  @IsIn([3, 6, 12])
  serviceDurationMonths?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  expiresHours?: number;
}



export class PathwayPreviewDto {
  @IsArray()
  @ArrayMaxSize(20)
  @IsIn(INVITE_DISEASES, { each: true })
  diseases: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  characteristics?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(7)
  @IsString({ each: true })
  @IsIn(
    MANAGEMENT_CATEGORY_VALUES,
    { each: true },
  )
  managementCategories?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  age?: number;

  @IsOptional()
  @IsIn(['male', 'female', 'other', 'unknown'])
  sex?: string;
}

export class UpdatePatientBasicDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @Matches(/^1\d{10}$/, { message: 'phone must be 11 digits' })
  phone?: string;

  @IsOptional()
  @IsIn(['male', 'female', 'other', 'unknown'])
  sex?: string;

  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  organizationId?: string;

  @IsOptional()
  @IsString()
  @Transform(({ value }) => normalizeIdNumber(value))
  @Matches(/^\d{17}[\dX]$|^\d{15}$/, {
    message: '身份证号需为 18 位（末位可为 X）或 15 位',
  })
  idNumber?: string;


  @IsOptional()
  @IsIn(['free', 'paid'])
  serviceTier?: 'free' | 'paid';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  servicePackageId?: string;

  @IsOptional()
  @IsInt()
  @IsIn([3, 6, 12])
  serviceDurationMonths?: number;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(7)
  @IsString({ each: true })
  @IsIn(MANAGEMENT_CATEGORY_VALUES, { each: true })
  managementCategories?: string[];
}

export class UpdateFamilyMemberDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  relationship?: string;

  @IsOptional()
  @IsIn(['male', 'female', 'other', 'unknown'])
  sex?: string;

  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @IsOptional()
  @Matches(/^1\d{10}$/, { message: 'phone must be 11 digits' })
  phone?: string;

  @IsOptional()
  @IsIn(['free', 'paid'])
  serviceTier?: 'free' | 'paid';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  servicePackageId?: string;

  @IsOptional()
  @IsInt()
  @IsIn([3, 6, 12])
  serviceDurationMonths?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(7)
  @IsString({ each: true })
  @IsIn(MANAGEMENT_CATEGORY_VALUES, { each: true })
  managementCategories?: string[];
}
