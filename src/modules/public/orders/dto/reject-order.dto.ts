import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class RejectOrderDto {
  @ApiProperty({
    description: 'Alasan vendor menolak pesanan ini',
    example: 'Tanggal yang diminta sudah penuh',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  @MaxLength(1000)
  rejectReason: string;
}
