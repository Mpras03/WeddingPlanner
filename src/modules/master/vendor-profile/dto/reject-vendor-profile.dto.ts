import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class RejectVendorProfileDto {
  @ApiProperty({
    description: 'Alasan admin menolak pengajuan verifikasi vendor',
    example: 'Dokumen legalitas belum lengkap',
  })
  @IsString()
  @IsNotEmpty()
  rejectReason: string;
}
