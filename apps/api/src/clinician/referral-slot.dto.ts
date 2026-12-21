import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateReferralSlotDto {
  @IsString()
  @MaxLength(100)
  department: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  doctorId?: string;

  @IsDateString()
  startsAt: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsInt()
  @Min(1)
  @Max(100)
  capacity: number;
}
