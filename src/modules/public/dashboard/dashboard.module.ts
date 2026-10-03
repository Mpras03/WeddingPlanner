import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DashboardService } from './dashboard.service';
import { BudgetService } from './budget.service';
import { BudgetController, DashboardController } from './dashboard.controller';
import { Order } from '../orders/entities/order.entity';
import { OrderPayment } from '../order-payments/entities/order-payment.entity';
import { VendorProductReview } from '../vendor-product-reviews/entities/vendor-product-review.entity';
import { VendorProduct } from '../../master/vendor-products/entities/vendor-product.entity';
import { VendorProfile } from '../../master/vendor-profile/entities/vendor-profile.entity';
import { CustomerProfile } from '../../master/customer-profile/entities/customer-profile.entity';
import { User } from '../../master/users/entities/user.entity';
import { WeddingTask } from '../../master/wedding-tasks/entities/wedding-task.entity';
import { CallerContextModule } from '../../../common/auth/caller-context.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Order,
      OrderPayment,
      VendorProductReview,
      VendorProduct,
      VendorProfile,
      CustomerProfile,
      User,
      WeddingTask,
    ]),
    CallerContextModule,
  ],
  providers: [DashboardService, BudgetService],
  controllers: [DashboardController, BudgetController],
  exports: [BudgetService],
})
export class DashboardModule {}
