import {
  IsDateString,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class RebookReferralDto {
  @IsOptional()
  @IsDateString()
  preferredAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  slotId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
