import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class RejectVendorProfileDto {
  @ApiProperty({
    description: 'Alasan admin menolak pengajuan verifikasi vendor',
    example: 'Dokumen legalitas belum lengkap',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  @MaxLength(1000)
  rejectReason: string;
}
