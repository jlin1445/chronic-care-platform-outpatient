import { IsOptional, IsString, MaxLength } from 'class-validator';

export class NoShowDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
