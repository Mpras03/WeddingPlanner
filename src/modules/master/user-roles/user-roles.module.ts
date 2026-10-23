import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { UserRole } from './entities/user-role.entity';
import { User } from '../users/entities/user.entity';
import { Role } from '../roles/entities/role.entity';

import { UserRolesController } from './user-roles.controller';
import { UserRolesService } from './user-roles.service';
import { CallerContextModule } from '../../../common/auth/caller-context.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserRole,
      User,
      Role,
    ]),
    CallerContextModule,
  ],
  controllers: [UserRolesController],
  providers: [UserRolesService],
  exports: [UserRolesService],
})
export class UserRolesModule {}