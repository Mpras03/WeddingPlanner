import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AttachmentController } from './attachment.controller';
import { AttachmentService } from './attachment.service';
import { AttachmentAccessService } from './attachment-access.service';
import { Attachment } from './entities/attachment.entity';
import { LocalStorageProvider } from './storage/local-storage.provider';
import { STORAGE_PROVIDER } from './storage/storage-provider.interface';
import { VendorProduct } from '../vendor-products/entities/vendor-product.entity';
import { VerificationDocument } from '../verification-documents/entities/verification-document.entity';
import { Order } from '../../public/orders/entities/order.entity';
import { OrderPayment } from '../../public/order-payments/entities/order-payment.entity';
import { OrderMessage } from '../../public/order-messages/entities/order-message.entity';
import { VendorProductReview } from '../../public/vendor-product-reviews/entities/vendor-product-review.entity';
import { CallerContextModule } from '../../../common/auth/caller-context.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Attachment,
      VendorProduct,
      VerificationDocument,
      Order,
      OrderPayment,
      OrderMessage,
      VendorProductReview,
    ]),
    CallerContextModule,
  ],
  controllers: [AttachmentController],
  providers: [
    AttachmentService,
    AttachmentAccessService,
    { provide: STORAGE_PROVIDER, useClass: LocalStorageProvider },
  ],
  exports: [AttachmentService],
})
export class AttachmentModule {}
