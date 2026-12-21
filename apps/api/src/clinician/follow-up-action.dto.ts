import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export class FollowUpActionDto {
  @IsIn(['complete', 'postpone'])
  action: 'complete' | 'postpone';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  days?: number;
}
