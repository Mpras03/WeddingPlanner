import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class FindAllOrderMessageDto {
  @ApiPropertyOptional({
    description:
      'Halaman (dimulai dari 1). Halaman 1 = pesan TERBARU; isi tiap halaman tetap diurutkan lama → baru agar bisa langsung dirender di chat.',
    example: 1,
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pageNumber?: number = 1;

  @ApiPropertyOptional({
    description: 'Jumlah pesan per halaman (maks 100)',
    example: 30,
    default: 30,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 30;
}
