import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { VendorProductStatus } from '../vendor-product-status.enum';

// Body dikirim sebagai multipart/form-data (karena ada file upload gambar produk), jadi field
// boolean dikirim sebagai string oleh frontend lalu di-parse di sini sebelum divalidasi.
function parseIfJsonString({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

export class CreateVendorProductDto {
  @ApiProperty({
    description: 'Id vendor profile pemilik produk ini',
    example: 1,
  })
  @Type(() => Number)
  @IsInt()
  @IsNotEmpty()
  vendorId: number;

  @ApiPropertyOptional({ example: 'Catering' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @ApiProperty({ example: 'Paket Catering Premium 500 Pax' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiPropertyOptional({
    example: 'Paket catering lengkap dengan live cooking station',
  })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiProperty({ example: 250000000 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  price: number;

  @ApiPropertyOptional({ example: 50000000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minimumDp?: number;

  @ApiPropertyOptional({ example: '8 jam' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  duration?: string;

  @ApiPropertyOptional({ example: 500 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  guestCapacity?: number;

  @ApiPropertyOptional({
    description:
      'Kapasitas pesanan per tanggal acara untuk produk ini (default 1). Tanggal dianggap penuh bila jumlah order aktif di tanggal tsb sudah mencapai angka ini.',
    example: 1,
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxOrdersPerDay?: number;

  @ApiPropertyOptional({ example: 'Jabodetabek' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  serviceArea?: string;

  @ApiPropertyOptional({
    example: 'Pembayaran DP 50% saat booking, pelunasan H-7 sebelum acara',
  })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  terms?: string;

  @ApiProperty({
    enum: VendorProductStatus,
    example: VendorProductStatus.DRAFT,
  })
  @IsIn(Object.values(VendorProductStatus))
  status: VendorProductStatus;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @Transform(parseIfJsonString)
  @IsBoolean()
  active?: boolean;
}
