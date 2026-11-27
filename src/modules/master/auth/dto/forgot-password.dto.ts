import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, MaxLength } from 'class-validator';

export class ForgotPasswordDto {
  @ApiProperty({
    description: 'Email user yang lupa password',
    example: 'johndoe@example.com',
  })
  @IsNotEmpty()
  @IsEmail()
  @MaxLength(255)
  @MaxLength(255)
  email: string;
}
