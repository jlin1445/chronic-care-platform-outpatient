import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateBreakGlassDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  patientId: string;

  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string;

  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(120)
  minutes?: number;
}
