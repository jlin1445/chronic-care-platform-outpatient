import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ConsentDto {
  @IsString()
  @IsIn(['care', 'referral', 'analytics', 'partner_service'])
  purpose: string;

  @IsString()
  @MaxLength(30)
  version: string;

  @IsObject()
  scope: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  recipientOrgId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  recipientUserId?: string;

  @IsOptional()
  @IsArray()
  @IsIn(
    [
      'all',
      'profile',
      'contact',
      'lifestyle',
      'vitals',
      'medications',
      'labs',
      'documents',
      'alerts',
      'followups',
      'referrals',
    ],
    { each: true },
  )
  dataScopes?: string[];

  @IsOptional()
  @IsISO8601()
  expiresAt?: string;
}

export class BaselineDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  age?: number;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Matches(/^[0-9+\-\s]{5,30}$/, {
    message: 'contactPhone must contain 5-30 digits, spaces, + or -',
  })
  contactPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  currentAddress?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  idNumber?: string;

  @IsOptional()
  @IsNumber()
  @Min(50)
  @Max(250)
  heightCm?: number;

  @IsOptional()
  @IsNumber()
  @Min(2)
  @Max(500)
  weightKg?: number;

  @IsOptional()
  @IsNumber()
  @Min(30)
  @Max(250)
  waistCm?: number;

  @IsOptional()
  @IsString()
  @IsIn(['male', 'female', 'unknown'])
  sex?: string;

  @IsOptional()
  @IsString()
  @IsIn(['never', 'former', 'current', 'unknown'])
  smokingStatus?: string;

  @IsOptional()
  @IsString()
  @IsIn(['none', 'occasional', 'regular', 'unknown'])
  alcoholUse?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  allergies?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  familyHistory?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  characteristics?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @IsString({ each: true })
  @IsIn(
    [
      'hypertension',
      'diabetes',
      'dyslipidemia',
      'hyperuricemia',
      'obesity',
      'suboptimal_health',
      'health_management',
    ],
    { each: true },
  )
  managementCategories?: string[];
}

export class DietDto {
  @IsOptional()
  @IsString()
  @IsIn(['low', 'medium', 'high', 'unknown'])
  saltLevel?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(30)
  vegetablesServings?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(50)
  sugaryDrinksPerWeek?: number;

  @IsOptional()
  @IsString()
  @IsIn(['low', 'medium', 'high', 'unknown'])
  oilLevel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  preferences?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  taboos?: string;

  @IsOptional()
  @IsString()
  @IsIn(['normal', 'difficult', 'unknown'])
  chewing?: string;
}

export class ActivityDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(7)
  daysPerWeek?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(600)
  minutesPerDay?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100000)
  stepsPerDay?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(24)
  sedentaryHours?: number;
}

export class SmokingDto {
  @IsOptional()
  @IsString()
  @IsIn(['never', 'former', 'current', 'unknown'])
  status?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  cigarettesPerDay?: number;

  @IsOptional()
  @IsISO8601()
  quitDate?: string;
}

export class AlcoholDto {
  @IsOptional()
  @IsString()
  @IsIn(['none', 'occasional', 'regular', 'unknown'])
  frequency?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(70)
  drinksPerWeek?: number;
}

export class SleepDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(24)
  hours?: number;

  @IsOptional()
  @IsString()
  @IsIn(['good', 'fair', 'poor', 'unknown'])
  quality?: string;
}

export class StressDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10)
  score?: number;
}

export class LifestyleCheckinDto {
  @IsOptional()
  @IsISO8601()
  recordedAt?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => DietDto)
  diet?: DietDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ActivityDto)
  activity?: ActivityDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => SmokingDto)
  smoking?: SmokingDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => AlcoholDto)
  alcohol?: AlcoholDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => SleepDto)
  sleep?: SleepDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => StressDto)
  stress?: StressDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  goals?: string[];
}

export class CreateMedicationDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10_000)
  dose?: number;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  doseUnit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  frequency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  route?: string;

  @IsOptional()
  @IsISO8601()
  startDate?: string;
}

export class MeasurementDto {
  @IsString()
  @IsIn(['blood_pressure', 'glucose', 'weight', 'spo2', 'symptom', 'other'])
  type:
    | 'blood_pressure'
    | 'glucose'
    | 'weight'
    | 'spo2'
    | 'symptom'
    | 'other';

  @IsISO8601()
  measuredAt: string;

  @IsString()
  @IsIn(['patient', 'family_proxy', 'clinician', 'device', 'lab', 'import'])
  source: string;

  @IsObject()
  values: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  context?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  clientRequestId?: string;
}



export class FollowUpResponseDto {
  @IsString()
  @IsIn(['acknowledged', 'reschedule', 'unavailable'])
  response: 'acknowledged' | 'reschedule' | 'unavailable';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}
