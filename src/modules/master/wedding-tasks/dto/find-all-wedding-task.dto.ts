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
import { WeddingTaskStatus } from '../wedding-task-status.enum';
import { WeddingTaskCategory } from '../wedding-task-category.enum';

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

const SORT_OPTIONS = ['due_asc', 'due_desc'] as const;
type SortOption = (typeof SORT_OPTIONS)[number];

export class FindAllWeddingTaskDto {
  @ApiPropertyOptional({
    description:
      'Cari berdasarkan title, assignee, atau notes (partial match, case-insensitive)',
    example: '',
  })
  @IsOptional()
  @IsString()
  filter?: string;

  @ApiPropertyOptional({
    enum: WeddingTaskCategory,
    description: 'Filter berdasarkan kategori',
  })
  @IsOptional()
  @IsIn(Object.values(WeddingTaskCategory))
  category?: WeddingTaskCategory;

  @ApiPropertyOptional({
    enum: WeddingTaskStatus,
    description: 'Filter berdasarkan status',
  })
  @IsOptional()
  @IsIn(Object.values(WeddingTaskStatus))
  status?: WeddingTaskStatus;

  @ApiPropertyOptional({
    description: 'Filter tugas dengan flag "penting"',
    example: true,
  })
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  important?: boolean;

  @ApiPropertyOptional({
    description:
      'Filter tugas yang sudah lewat tenggat (dueDate < hari ini) dan belum selesai/dilewati',
    example: true,
  })
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  overdue?: boolean;

  @ApiPropertyOptional({
    description: 'Urutkan berdasarkan tanggal jatuh tempo',
    enum: SORT_OPTIONS,
    example: 'due_asc',
  })
  @IsOptional()
  @IsIn(SORT_OPTIONS)
  sortBy?: SortOption;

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
