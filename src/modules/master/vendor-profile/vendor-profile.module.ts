import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { VendorProfileService } from './vendor-profile.service';
import { VendorProfileController } from './vendor-profile.controller';
import { VendorProfile } from './entities/vendor-profile.entity';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../user-roles/entities/user-role.entity';
import { ContactsModule } from '../contacts/contacts.module';
import { BankAccountsModule } from '../bank-accounts/bank-accounts.module';
import { VerificationDocumentsModule } from '../verification-documents/verification-documents.module';
import { AttachmentModule } from '../attachment/attachment.module';
import { NotificationsModule } from '../../public/notifications/notifications.module';
import { VendorProduct } from '../vendor-products/entities/vendor-product.entity';
import { VendorProductReview } from '../../public/vendor-product-reviews/entities/vendor-product-review.entity';
import { Order } from '../../public/orders/entities/order.entity';
import { CallerContextModule } from '../../../common/auth/caller-context.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      VendorProfile,
      User,
      UserRole,
      VendorProduct,
      VendorProductReview,
      Order,
    ]),
    CallerContextModule,
    ContactsModule,
    BankAccountsModule,
    VerificationDocumentsModule,
    AttachmentModule,
    NotificationsModule,
  ],
  providers: [VendorProfileService],
  controllers: [VendorProfileController],
  exports: [VendorProfileService],
})
export class VendorProfileModule {}
