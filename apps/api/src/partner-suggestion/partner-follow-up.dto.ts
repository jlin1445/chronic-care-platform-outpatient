import {
  IsIn,
  IsInt,
  Max,
  Min,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CompletePartnerFollowUpDto {
  @IsIn(['completed', 'declined', 'unable_to_contact'])
  outcome!: 'completed' | 'declined' | 'unable_to_contact';

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  note?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  serviceSummary?: string;

  @IsOptional()
  @IsISO8601()
  nextContactAt?: string;
}

export class PatientAppointmentResponseDto {
  @IsIn(['confirmed', 'reschedule', 'declined'])
  response!: 'confirmed' | 'reschedule' | 'declined';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsISO8601()
  preferredAt?: string;
}

export class ServiceAttentionDto {
  @IsIn(['request_follow_up', 'acknowledge'])
  action!: 'request_follow_up' | 'acknowledge';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RateServiceAppointmentDto {
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  feedback?: string;
}
