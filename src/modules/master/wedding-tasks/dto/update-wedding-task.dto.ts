import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { WeddingTaskStatus } from '../wedding-task-status.enum';
import { WeddingTaskCategory } from '../wedding-task-category.enum';
import { WeddingTaskSubtaskItemDto } from './create-wedding-task.dto';

export class UpdateWeddingTaskDto {
  @ApiPropertyOptional({
    description:
      'Id order in-platform yang terkait — kirim null untuk melepas tautan order',
    example: 1,
    nullable: true,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  orderId?: number | null;

  @ApiPropertyOptional({ example: 'Survey dan booking venue' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({
    enum: WeddingTaskCategory,
    example: WeddingTaskCategory.VENUE,
  })
  @IsOptional()
  @IsIn(Object.values(WeddingTaskCategory))
  category?: WeddingTaskCategory;

  @ApiPropertyOptional({ description: 'Teks panduan pengerjaan tugas' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  guide?: string;

  @ApiPropertyOptional({ example: 90 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  daysBeforeEvent?: number;

  @ApiPropertyOptional({ example: '2027-03-20' })
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  customDue?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  important?: boolean;

  @ApiPropertyOptional({
    enum: WeddingTaskStatus,
    example: WeddingTaskStatus.COMPLETED,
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

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @ApiPropertyOptional({
    description:
      'Daftar sub-langkah checklist — kalau dikirim, MENGGANTI SELURUH daftar subtask yang ada (bukan menambah)',
    type: [WeddingTaskSubtaskItemDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WeddingTaskSubtaskItemDto)
  subtasks?: WeddingTaskSubtaskItemDto[];
}
