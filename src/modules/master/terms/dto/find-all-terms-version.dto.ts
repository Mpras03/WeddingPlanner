import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { TermsType } from '../terms-type.enum';

export class FindAllTermsVersionDto {
  @ApiPropertyOptional({ enum: TermsType })
  @IsOptional()
  @IsEnum(TermsType)
  termsType?: TermsType;
}
