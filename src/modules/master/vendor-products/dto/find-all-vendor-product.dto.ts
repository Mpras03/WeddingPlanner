import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { VendorProductStatus } from '../vendor-product-status.enum';

export enum VendorProductSortBy {
  NEWEST = 'newest',
  PRICE_ASC = 'price_asc',
  PRICE_DESC = 'price_desc',
  RATING = 'rating',
  POPULAR = 'popular',
}

// Query string selalu string — "false" harus jadi false (bukan true seperti @Type(() => Boolean)).
function parseBooleanQuery({ value }: { value: unknown }): unknown {
  if (value === 'true' || value === true) return true;
  if (value === 'false' || value === false) return false;
  return value;
}

export class FindAllVendorProductDto {
  @ApiPropertyOptional({
    description:
      'Kata kunci: dicari di nama produk, kategori, deskripsi, dan nama toko vendor (partial match, case-insensitive)',
    example: '',
  })
  @IsOptional()
  @IsString()
  filter?: string;

  @ApiPropertyOptional({
    description: 'Filter berdasarkan id vendor profile pemilik produk',
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  vendorId?: number;

  @ApiPropertyOptional({
    description: 'Filter berdasarkan status produk',
    enum: VendorProductStatus,
    example: VendorProductStatus.ACTIVE,
  })
  @IsOptional()
  @IsIn(Object.values(VendorProductStatus))
  status?: VendorProductStatus;

  @ApiPropertyOptional({
    description:
      'Filter kategori (boleh lebih dari satu, pisahkan dengan koma). Pencocokan tidak peka huruf besar/kecil dan menganggap "_"/"-" sama dengan spasi, jadi value maupun label parameter bisa dipakai.',
    example: 'catering,Wedding Organizer',
  })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({
    description:
      'Filter lokasi (partial match) pada area layanan produk, kota, atau provinsi vendor',
    example: 'Jakarta',
  })
  @IsOptional()
  @IsString()
  location?: string;

  @ApiPropertyOptional({
    description: 'Harga minimum (rupiah)',
    example: 10000000,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional({
    description: 'Harga maksimum (rupiah)',
    example: 300000000,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({
    description: 'Kapasitas tamu minimum (guestCapacity produk ≥ nilai ini)',
    example: 300,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  minCapacity?: number;

  @ApiPropertyOptional({
    description:
      'Urutan: newest (default), price_asc, price_desc, rating (rating rata-rata ulasan aktif), popular (jumlah order COMPLETED)',
    enum: VendorProductSortBy,
    default: VendorProductSortBy.NEWEST,
  })
  @IsOptional()
  @IsIn(Object.values(VendorProductSortBy))
  sortBy?: VendorProductSortBy = VendorProductSortBy.NEWEST;

  @ApiPropertyOptional({
    description:
      'true = mode marketplace: hanya produk ACTIVE & active milik vendor yang aktif dan sudah VERIFIED',
    example: true,
  })
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  marketplace?: boolean;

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
