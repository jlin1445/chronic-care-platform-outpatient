import {
  IsArray,
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateOrganizationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;
  @IsString()
  @IsIn([
    'health_authority',
    'network',
    'hospital',
    'primary_care',
    'site',
    'department',
  ])
  type:
    | 'health_authority'
    | 'network'
    | 'hospital'
    | 'primary_care'
    | 'site'
    | 'department';

  @IsOptional()
  @IsString()
  @IsIn([
    'city_health',
    'district_health',
    'street',
    'community',
    'tertiary',
    'secondary',
    'primary',
  ])
  adminLevel?:
    | 'city_health'
    | 'district_health'
    | 'street'
    | 'community'
    | 'tertiary'
    | 'secondary'
    | 'primary';

  @IsOptional()
  @IsString()
  @IsIn(['tertiary', 'secondary', 'primary', 'none'])
  serviceLevel?: 'tertiary' | 'secondary' | 'primary' | 'none';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  networkId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  parentId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{3,80}$/)
  id?: string;
}

export class UpdateOrganizationNameDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;
}

export class SetOrganizationOnCallDto {
  @IsString()
  @MaxLength(80)
  userId: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  weekdays?: string;

  @IsOptional()
  @IsString()
  startMinute?: string;

  @IsOptional()
  @IsString()
  endMinute?: string;
}

export class UpdateOrganizationOnCallDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  userId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  weekdays?: string;

  @IsOptional()
  @IsString()
  startMinute?: string;

  @IsOptional()
  @IsString()
  endMinute?: string;
}

export class CopyOrganizationOnCallDto {
  @IsString()
  @MaxLength(80)
  targetOrganizationId: string;

  @IsOptional()
  @IsObject()
  mappings?: Record<string, string>;
}

export class CreateTenantHolidayDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name: string;

  @IsOptional()
  @IsIn(['holiday', 'workday'])
  kind?: 'holiday' | 'workday';
}

export class ImportTenantHolidaysDto {
  @IsArray()
  items: Array<{
    date: string;
    name: string;
    kind?: 'holiday' | 'workday';
  }>;
}

export class CreateOnCallTemplateDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  @IsString()
  @MaxLength(80)
  sourceOrganizationId: string;
}

export class UpdateOnCallTemplateDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsArray()
  shifts?: unknown[];
}

export class ApplyOnCallTemplateDto {
  @IsString()
  @MaxLength(80)
  templateId: string;

  @IsOptional()
  @IsObject()
  mappings?: Record<string, string>;
}

export class UpdateStaffNameDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;
}

export class UpdateStaffOrganizationDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  organizationId?: string;
}

export class CreateStaffDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsString()
  @Matches(/^1[3-9]\d{9}$/)
  phone: string;

  @IsString()
  @IsIn([
    'gp',
    'specialist',
    'org_admin',
    'district_admin',
    'network_admin',
    'city_admin',
    'auditor',
    'dpo',
  ])
  role:
    | 'gp'
    | 'specialist'
    | 'org_admin'
    | 'district_admin'
    | 'network_admin'
    | 'city_admin'
    | 'auditor'
    | 'dpo';

  @IsString()
  organizationId: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(200)
  email?: string;

  @IsString()
  @MinLength(8)
  @MaxLength(64)
  password: string;
}

export class SetStaffPasswordDto {
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  password: string;
}

export class UpdateStaffEmailDto {
  @IsEmail()
  @MaxLength(200)
  email: string;
}

export class SyncStaffAccessDto {
  @IsString()
  @IsIn(['add', 'remove'])
  action: 'add' | 'remove';
}

export class SetStaffAccessDto {
  @IsString()
  @IsIn(['pending', 'added', 'removed'])
  status: 'pending' | 'added' | 'removed';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class SetStaffStatusDto {
  @IsString()
  @IsIn(['active', 'disabled'])
  status: 'active' | 'disabled';
}

export class UpdateStaffProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @Matches(/^1[3-9]\d{9}$/, { message: 'phone must be a valid mobile number' })
  phone?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(200)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  organizationId?: string;

  @IsOptional()
  mfaRequired?: boolean;
}
