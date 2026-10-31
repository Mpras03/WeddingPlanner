import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TermsService } from './terms.service';
import { TermsController } from './terms.controller';
import { TermsVersion } from './entities/terms-version.entity';
import { UserTermsAcceptance } from './entities/user-terms-acceptance.entity';
import { CallerContextModule } from '../../../common/auth/caller-context.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([TermsVersion, UserTermsAcceptance]),
    CallerContextModule,
  ],
  providers: [TermsService],
  controllers: [TermsController],
  exports: [TermsService],
})
export class TermsModule {}
