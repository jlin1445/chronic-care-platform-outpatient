import {
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export const CARE_ACCESS_SCOPES = [
  'all',
  'profile',
  'vitals',
  'medications',
  'labs',
  'documents',
  'alerts',
  'followups',
  'referrals',
] as const;

export const CARE_ACCESS_PURPOSES = [
  'care',
  'referral',
  'co_management',
  'quality_review',
] as const;

export class UpdatePatientOrganizationDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  organizationId?: string;
}

export class UpdatePatientAffiliationDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  residentOrgId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  managingOrgId?: string;
}

export class AssignResponsibilityDto {
  @IsString()
  @MaxLength(80)
  clinicianId: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class GrantPatientCareAccessDto {
  @IsString()
  @MaxLength(80)
  organizationId: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  userId?: string;

  @IsOptional()
  @IsArray()
  @IsIn(CARE_ACCESS_SCOPES, { each: true })
  dataScopes?: string[];

  @IsOptional()
  @IsIn(CARE_ACCESS_PURPOSES)
  purpose?: string;

  @IsOptional()
  @IsISO8601()
  expiresAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  consentReceiptId?: string;

  @IsOptional()
  @IsBoolean()
  legacyException?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  legacyReason?: string;
}
