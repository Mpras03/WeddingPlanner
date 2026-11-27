import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class EncryptDataDto {
  @ApiProperty({
    description: 'Data plain text yang akan dienkripsi',
    example: 'MySecretPassword123',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(512)
  @MaxLength(512)
  plainText: string;
}
