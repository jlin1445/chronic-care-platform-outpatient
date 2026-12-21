import { IsOptional, IsString, Length, MaxLength } from 'class-validator';

export class DeveloperVerifyDto {
  @IsString()
  @Length(16, 256)
  accessKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  appVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  deviceLabel?: string;
}
