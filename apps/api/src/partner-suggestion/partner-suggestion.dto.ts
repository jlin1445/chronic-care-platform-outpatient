import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreatePartnerSuggestionDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  patientId?: string;

  @IsIn(['lifestyle', 'education'])
  type!: 'lifestyle' | 'education';

  @IsString()
  @MaxLength(120)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  goal?: string;

  @IsString()
  @MaxLength(3000)
  advice!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  precautions?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  sourceRefs?: string[];

  @IsOptional()
  domains?: Record<string, unknown>;

  @IsOptional()
  screening?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  reviewAt?: string;
}

export class UpdatePartnerSuggestionDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  type?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  goal?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  advice?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  precautions?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  sourceRefs?: string[];

  @IsOptional()
  domains?: Record<string, unknown>;

  @IsOptional()
  screening?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  reviewAt?: string;
}

export class ReviewPartnerSuggestionDto {
  @IsIn(['approve', 'changes', 'reject'])
  action!: 'approve' | 'changes' | 'reject';

  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  goal?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  advice?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  precautions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reviewNote?: string;

  @IsOptional()
  domains?: Record<string, unknown>;

  @IsOptional()
  screening?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  reviewAt?: string;

  @IsOptional()
  screeningReviewed?: boolean;
}
