import {
  IsDateString,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class ScheduleReferralDto {
  @IsDateString()
  appointmentAt: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  toDepartment?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  toDoctorId?: string;
}
