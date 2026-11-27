import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CancelOrderDto {
  @ApiPropertyOptional({
    description: 'Alasan pembatalan (opsional)',
    example: 'Berubah rencana, tidak jadi menggunakan vendor ini',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
