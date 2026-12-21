import { Module } from '@nestjs/common';
import { CareGapTaskService } from './care-gap-task.service';

@Module({
  providers: [CareGapTaskService],
  exports: [CareGapTaskService],
})
export class CareGapModule {}
