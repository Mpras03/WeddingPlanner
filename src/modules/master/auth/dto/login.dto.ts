import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({
    description: 'Email user',
    example: 'johndoe@example.com',
  })
  @IsNotEmpty()
  @IsEmail()
  @MaxLength(255)
  @MaxLength(255)
  email: string;

  @ApiProperty({
    description:
      'Password yang sudah dienkripsi (cipherText) menggunakan endpoint POST /cryptography/encrypt',
    example: 'gk2mQY3f8h1sJd0aB9xLZQ==:8sM3nQpV1cKzT7hD2wRfXg==',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(512)
  @MaxLength(512)
  password: string;
}
