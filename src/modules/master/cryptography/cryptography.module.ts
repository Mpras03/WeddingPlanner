import { Module } from '@nestjs/common';
import { CryptographyService } from './cryptography.service';
import { PasswordService } from './password.service';
import { CryptographyController } from './cryptography.controller';

@Module({
  providers: [CryptographyService, PasswordService],
  controllers: [CryptographyController],
  exports: [CryptographyService, PasswordService],
})
export class CryptographyModule {}
