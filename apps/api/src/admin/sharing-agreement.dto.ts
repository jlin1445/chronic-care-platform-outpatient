import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateSharingAgreementDto {
  @IsString()
  @MaxLength(80)
  fromOrgId: string;

  @IsString()
  @MaxLength(80)
  toOrgId: string;

  @IsIn(['same_group', 'medical_alliance', 'cross_group'])
  agreementType: 'same_group' | 'medical_alliance' | 'cross_group';

  @IsOptional()
  @IsDateString()
  validFrom?: string;

  @IsOptional()
  @IsDateString()
  validTo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
