import { IsString } from 'class-validator';
import { BatchClaimAlertsDto } from './batch-alert.dto';

export class BatchAssignAlertsDto extends BatchClaimAlertsDto {
  @IsString()
  assigneeId: string;
}
