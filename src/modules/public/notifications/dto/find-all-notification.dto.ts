import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

// Query string selalu berupa string ("true"/"false"), jadi di-parse dulu ke boolean asli sebelum
// divalidasi — @Type(() => Boolean) TIDAK dipakai karena Boolean("false") bernilai true di JS.
function parseBooleanQuery({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

export class FindAllNotificationDto {
  @ApiPropertyOptional({
    description:
      'Filter berdasarkan status baca (true = sudah dibaca, false = belum dibaca)',
    example: false,
  })
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  isRead?: boolean;

  @ApiPropertyOptional({
    description: 'Halaman yang ingin ditampilkan (dimulai dari 1)',
    example: 1,
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pageNumber?: number = 1;

  @ApiPropertyOptional({
    description: 'Jumlah data per halaman (maks 100)',
    example: 10,
    default: 10,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 10;
}
