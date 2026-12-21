import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateTransferRequestDto {
  @IsString()
  @MaxLength(80)
  toOrgId: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class RejectTransferRequestDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
