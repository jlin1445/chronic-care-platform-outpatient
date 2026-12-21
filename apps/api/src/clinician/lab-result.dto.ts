import {
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateLabResultDto {
  @IsString()
  @MaxLength(30)
  code: string;

  @IsNumber()
  @Min(0)
  valueNum: number;

  @IsString()
  @MaxLength(30)
  unit: string;

  @IsISO8601()
  collectedAt: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  panel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  refRange?: string;

  @IsOptional()
  @IsISO8601()
  reportedAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  labName?: string;
}
