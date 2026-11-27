import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class TermsBlockDto {
  @ApiProperty({ enum: ['paragraph', 'table'], example: 'paragraph' })
  @IsIn(['paragraph', 'table'])
  kind: 'paragraph' | 'table';

  @ApiPropertyOptional({ example: '1.  DEFINISI DAN INTERPRETASI' })
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  text?: string;

  @ApiPropertyOptional({
    description: 'Khusus kind "table": baris pertama adalah header',
    example: [
      ['Kolom A', 'Kolom B'],
      ['Isi A', 'Isi B'],
    ],
  })
  @IsOptional()
  @IsArray({ each: true })
  rows?: string[][];
}
