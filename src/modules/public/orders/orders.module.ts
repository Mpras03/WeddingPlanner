import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';
import { OrdersAutoCompleteScheduler } from './orders-auto-complete.scheduler';
import { Order } from './entities/order.entity';
import { CustomerProfile } from '../../master/customer-profile/entities/customer-profile.entity';
import { VendorProfile } from '../../master/vendor-profile/entities/vendor-profile.entity';
import { VendorProduct } from '../../master/vendor-products/entities/vendor-product.entity';
import { BankAccount } from '../../master/bank-accounts/entities/bank-account.entity';
import { OrderPaymentsModule } from '../order-payments/order-payments.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { VendorProductsModule } from '../../master/vendor-products/vendor-products.module';
import { CallerContextModule } from '../../../common/auth/caller-context.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Order,
      CustomerProfile,
      VendorProfile,
      VendorProduct,
      BankAccount,
    ]),
    OrderPaymentsModule,
    NotificationsModule,
    VendorProductsModule,
    CallerContextModule,
  ],
  providers: [OrdersService, OrdersAutoCompleteScheduler],
  controllers: [OrdersController],
  exports: [OrdersService],
})
export class OrdersModule {}
