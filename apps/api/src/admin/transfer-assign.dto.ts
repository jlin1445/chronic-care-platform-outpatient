import { IsString, MaxLength } from 'class-validator';

export class AssignTransferFollowUpDto {
  @IsString()
  @MaxLength(80)
  clinicianId: string;
}
