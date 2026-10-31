import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { TermsType } from '../terms-type.enum';
import { TermsBlockDto } from './terms-block.dto';

export class CreateTermsVersionDto {
  @ApiProperty({ enum: TermsType, example: TermsType.CUSTOMER })
  @IsEnum(TermsType)
  termsType: TermsType;

  @ApiProperty({ example: '1.1' })
  @Transform(({ value }) => value?.trim())
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  version: string;

  @ApiProperty({ example: 'Syarat & Ketentuan Pengguna' })
  @Transform(({ value }) => value?.trim())
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;

  @ApiProperty({ type: [TermsBlockDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => TermsBlockDto)
  content: TermsBlockDto[];

  @ApiPropertyOptional({
    description: 'Tanggal mulai berlaku, default waktu saat ini',
    example: '2026-11-01T00:00:00.000Z',
  })
  @IsOptional()
  @IsDateString()
  effectiveAt?: string;

  @ApiPropertyOptional({
    description:
      'true = langsung jadikan versi aktif (versi aktif sebelumnya otomatis dinonaktifkan)',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  activate?: boolean;
}
