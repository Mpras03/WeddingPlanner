import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CallerContextService } from './caller-context.service';
import { UserRole } from '../../modules/master/user-roles/entities/user-role.entity';
import { CustomerProfile } from '../../modules/master/customer-profile/entities/customer-profile.entity';
import { VendorProfile } from '../../modules/master/vendor-profile/entities/vendor-profile.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserRole, CustomerProfile, VendorProfile]),
  ],
  providers: [CallerContextService],
  exports: [CallerContextService],
})
export class CallerContextModule {}
