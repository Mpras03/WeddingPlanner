import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class UpsertWeddingPlanDto {
  @ApiPropertyOptional({
    description: 'Sertakan tugas template khusus pernikahan adat',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  traditional?: boolean;

  @ApiPropertyOptional({
    description:
      'Sertakan tugas template khusus acara outdoor (mis. rencana cadangan hujan)',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  outdoor?: boolean;

  @ApiPropertyOptional({
    description:
      'Sertakan tugas template khusus koordinasi dengan Wedding Organizer',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  useWo?: boolean;

  @ApiPropertyOptional({
    description:
      'Kalau true, tanggal jatuh tempo tugas yang belum di-custom & belum selesai otomatis bergeser saat tanggal pernikahan berubah',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  autoReschedule?: boolean;
}
