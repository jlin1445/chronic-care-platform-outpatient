import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export const LIFESTYLE_DOMAINS = ['diet', 'exercise', 'sleep', 'psych'] as const;
export type LifestyleDomain = (typeof LIFESTYLE_DOMAINS)[number];

export class PrescriptionCheckinDto {
  @IsIn(LIFESTYLE_DOMAINS)
  domain!: LifestyleDomain;

  @IsBoolean()
  done!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsISO8601()
  recordedAt?: string;
}
