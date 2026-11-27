import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, Matches } from 'class-validator';

export class CheckAvailabilityDto {
  @ApiProperty({
    description: 'Tanggal acara yang ingin dicek (format YYYY-MM-DD)',
    example: '2026-12-20',
  })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'eventDate harus berformat YYYY-MM-DD',
  })
  @IsDateString(
    { strict: true },
    { message: 'eventDate bukan tanggal yang valid' },
  )
  eventDate: string;
}
