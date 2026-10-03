import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrderPaymentsService } from './order-payments.service';
import { OrderPaymentsController } from './order-payments.controller';
import { OrderPayment } from './entities/order-payment.entity';
import { Order } from '../orders/entities/order.entity';
import { OrderPaymentProof } from './entities/order-payment-proof.entity';
import { CallerContextModule } from '../../../common/auth/caller-context.module';
import { AttachmentModule } from '../../master/attachment/attachment.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      OrderPayment,
      OrderPaymentProof,
      Order,
    ]),
    CallerContextModule,
    AttachmentModule,
    NotificationsModule,
  ],
  providers: [OrderPaymentsService],
  controllers: [OrderPaymentsController],
  exports: [OrderPaymentsService],
})
export class OrderPaymentsModule {}
