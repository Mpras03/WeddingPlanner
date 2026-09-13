import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WeddingPlansService } from './wedding-plans.service';
import { WeddingPlansController } from './wedding-plans.controller';
import { WeddingPlan } from './entities/wedding-plan.entity';
import { CustomerProfile } from '../customer-profile/entities/customer-profile.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      WeddingPlan,
      CustomerProfile,
    ]),
  ],
  providers: [WeddingPlansService],
  controllers: [WeddingPlansController],
  exports: [WeddingPlansService],
})
export class WeddingPlansModule {}
