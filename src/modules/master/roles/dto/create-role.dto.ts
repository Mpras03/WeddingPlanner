import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateRoleDto {
  @ApiProperty({
    example: 'Administrator',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @MaxLength(100)
  roleName: string;

  @ApiProperty({
    example: 'Administrator System',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({
    example: true,
  })
  @IsBoolean()
  active: boolean;
}
