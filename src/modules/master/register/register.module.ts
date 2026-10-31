import { Module } from '@nestjs/common';
import { RegisterService } from './register.service';
import { RegisterController } from './register.controller';
import { CryptographyModule } from '../cryptography/cryptography.module';
import { AuthModule } from '../auth/auth.module';
import { TermsModule } from '../terms/terms.module';

@Module({
  imports: [
    CryptographyModule,
    AuthModule,
    TermsModule,
  ],
  providers: [RegisterService],
  controllers: [RegisterController],
})
export class RegisterModule {}