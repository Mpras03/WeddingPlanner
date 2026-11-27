import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { WeddingTaskStatus } from '../wedding-task-status.enum';
import { WeddingTaskCategory } from '../wedding-task-category.enum';

// Diexport supaya bisa dipakai ulang di UpdateWeddingTaskDto tanpa duplikasi rule validasi.
export class WeddingTaskSubtaskItemDto {
  @ApiProperty({ example: 'Survey 3 lokasi venue' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  done?: boolean;
}

export class CreateWeddingTaskDto {
  @ApiPropertyOptional({
    description:
      'Id order in-platform yang terkait dengan tugas ini (opsional)',
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  orderId?: number;

  @ApiProperty({ example: 'Survey dan booking venue' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiProperty({
    enum: WeddingTaskCategory,
    example: WeddingTaskCategory.VENUE,
  })
  @IsIn(Object.values(WeddingTaskCategory))
  category: WeddingTaskCategory;

  @ApiPropertyOptional({ description: 'Teks panduan pengerjaan tugas' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  guide?: string;

  @ApiPropertyOptional({
    description:
      'Offset hari dari tanggal pernikahan untuk hitung jatuh tempo otomatis (boleh negatif untuk setelah acara)',
    example: 90,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  daysBeforeEvent?: number;

  @ApiPropertyOptional({ example: '2027-03-20' })
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional({
    description:
      'True kalau dueDate di-set manual (mencegah reschedule otomatis)',
    example: false,
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  customDue?: boolean;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  important?: boolean;

  @ApiPropertyOptional({
    enum: WeddingTaskStatus,
    example: WeddingTaskStatus.TODO,
    default: WeddingTaskStatus.TODO,
  })
  @IsOptional()
  @IsIn(Object.values(WeddingTaskStatus))
  status?: WeddingTaskStatus;

  @ApiPropertyOptional({ example: 'Saya' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  assignee?: string;

  @ApiPropertyOptional({ description: 'Catatan bebas' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiPropertyOptional({
    description: 'Nama/kontak vendor di luar aplikasi (bukan vendor_products)',
    example: 'Kembang Kertas Florist',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  externalVendor?: string;

  @ApiPropertyOptional({ example: 0, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @ApiPropertyOptional({
    description: 'Daftar sub-langkah checklist untuk tugas ini',
    type: [WeddingTaskSubtaskItemDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WeddingTaskSubtaskItemDto)
  subtasks?: WeddingTaskSubtaskItemDto[];
}
