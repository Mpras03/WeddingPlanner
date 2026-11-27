import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class DisputeOrderDto {
  @ApiProperty({
    description: 'Alasan sengketa diajukan',
    example: 'Vendor tidak hadir sesuai jadwal yang disepakati',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  @MaxLength(2000)
  reason: string;
}
