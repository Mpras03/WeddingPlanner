import { Module } from '@nestjs/common';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';

import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { CryptographyModule } from '../cryptography/cryptography.module';
import { CallerContextModule } from '../../../common/auth/caller-context.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    CryptographyModule,
    CallerContextModule,
  ],
  providers: [UsersService],
  controllers: [UsersController],
  exports: [UsersService],
})
export class UsersModule {}
