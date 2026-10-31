import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsPositive } from 'class-validator';

export class AcceptTermsDto {
  @ApiProperty({ description: 'id versi S&K aktif yang disetujui', example: 1 })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  termsVersionId: number;
}
