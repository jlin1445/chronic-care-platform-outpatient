import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class RestoreAlertsDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  ids: string[];
}

export class UpdateOrganizationProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phoneStatus?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  directoryNote?: string;

  @IsOptional()
  @IsBoolean()
  verified?: boolean;
}

export class ArchiveAlertsDto {
  @IsIn(['aged', 'test'])
  mode: 'aged' | 'test';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  days?: number;

  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

export class CloseTestAlertsDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  ids: string[];

  @IsString()
  @MaxLength(300)
  reason: string;
}
