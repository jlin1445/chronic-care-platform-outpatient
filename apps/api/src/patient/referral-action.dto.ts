import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CancelReferralAppointmentDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
