import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  Equals,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';

export class RegisterVendorDto {
  @ApiProperty({
    example: 'John Doe',
  })
  @Transform(({ value }) => value?.trim())
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @MaxLength(100)
  ownerName: string;

  @ApiProperty({
    example: 'Kencana Wedding Organizer',
  })
  @Transform(({ value }) => value?.trim())
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @MaxLength(100)
  businessName: string;

  @ApiProperty({
    example: 'vendor@example.com',
  })
  @Transform(({ value }) => value?.trim())
  @IsEmail()
  @IsNotEmpty()
  @MaxLength(255)
  @MaxLength(255)
  email: string;

  @ApiProperty({
    example: '081234567890',
  })
  @Transform(({ value }) => value?.trim())
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  @MaxLength(20)
  businessPhone: string;

  @ApiProperty({
    example: 'Jl. Sudirman No. 45, Jakarta',
  })
  @Transform(({ value }) => value?.trim())
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  @MaxLength(500)
  businessAddress: string;

  @ApiProperty({
    description:
      'Password dalam bentuk cipherText hasil dari POST /cryptography/encrypt',
    example: 'gk2mQY3f8h1sJd0aB9xLZQ==:8sM3nQpV1cKzT7hD2wRfXg==',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  @MaxLength(512)
  password: string;

  @ApiProperty({
    description:
      'Konfirmasi password, juga dalam bentuk cipherText hasil dari POST /cryptography/encrypt',
    example: 'gk2mQY3f8h1sJd0aB9xLZQ==:8sM3nQpV1cKzT7hD2wRfXg==',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  @MaxLength(512)
  confirmPassword: string;

  @ApiProperty({
    description:
      'Wajib true — user mencentang persetujuan syarat dan ketentuan',
    example: true,
  })
  @Equals(true, { message: 'Anda wajib menyetujui syarat dan ketentuan' })
  acceptedTerms: boolean;

  @ApiProperty({
    description:
      'id S&K aktif dari GET /terms/active/:type yang ditampilkan ke user',
    example: 1,
  })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  termsVersionId: number;
}
