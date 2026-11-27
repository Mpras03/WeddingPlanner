import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ChangePasswordDto {
  @ApiProperty({
    description:
      'resetToken yang dikembalikan POST /auth/verify-otp (purpose forgot_password). Berlaku singkat dan sekali pakai; identitas user diambil dari token ini.',
    example:
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOjEsIm90cElkIjoxMn0.signature',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(2048)
  resetToken: string;

  @ApiProperty({
    description:
      'Password baru dalam bentuk cipherText hasil dari POST /cryptography/encrypt',
    example: 'gk2mQY3f8h1sJd0aB9xLZQ==:8sM3nQpV1cKzT7hD2wRfXg==',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(512)
  newPassword: string;

  @ApiProperty({
    description:
      'Konfirmasi password baru, juga dalam bentuk cipherText hasil dari POST /cryptography/encrypt',
    example: 'gk2mQY3f8h1sJd0aB9xLZQ==:8sM3nQpV1cKzT7hD2wRfXg==',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(512)
  confirmNewPassword: string;
}
