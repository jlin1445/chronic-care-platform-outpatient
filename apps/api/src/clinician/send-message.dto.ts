import { IsString, MaxLength, MinLength } from 'class-validator';

export class SendPatientMessageDto {
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  body: string;
}
