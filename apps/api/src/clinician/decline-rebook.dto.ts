import { IsString, MaxLength, MinLength } from 'class-validator';

export class DeclineRebookDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
