import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrderMessagesService } from './order-messages.service';
import { OrderMessagesController } from './order-messages.controller';
import { OrderMessage } from './entities/order-message.entity';
import { Order } from '../orders/entities/order.entity';
import { AttachmentModule } from '../../master/attachment/attachment.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CallerContextModule } from '../../../common/auth/caller-context.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([OrderMessage, Order]),
    AttachmentModule,
    NotificationsModule,
    CallerContextModule,
  ],
  providers: [OrderMessagesService],
  controllers: [OrderMessagesController],
  exports: [OrderMessagesService],
})
export class OrderMessagesModule {}
