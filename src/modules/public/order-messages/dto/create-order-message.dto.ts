import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

// Body multipart/form-data: `message` (teks) dan/atau file `images` (maks 5). Minimal salah satu
// wajib diisi — divalidasi di service karena file tidak ikut melewati class-validator.
export class CreateOrderMessageDto {
  @ApiPropertyOptional({
    description: 'Isi pesan (opsional bila mengirim gambar)',
    example: 'Halo kak, apakah dekorasi bisa ditambah bunga mawar putih?',
    maxLength: 2000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  message?: string;
}
