import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RolesModule } from './modules/master/roles/roles.module';
import { UsersModule } from './modules/master/users/users.module';
import { UserRolesModule } from './modules/master/user-roles/user-roles.module';
import { AuthModule } from './modules/master/auth/auth.module';
import { CryptographyModule } from './modules/master/cryptography/cryptography.module';
import { CustomerProfileModule } from './modules/master/customer-profile/customer-profile.module';
import { VendorProfileModule } from './modules/master/vendor-profile/vendor-profile.module';
import { RegisterModule } from './modules/master/register/register.module';
import { TermsModule } from './modules/master/terms/terms.module';
import { AttachmentModule } from './modules/master/attachment/attachment.module';
import { ParameterModule } from './modules/master/parameter/parameter.module';
import { ContactsModule } from './modules/master/contacts/contacts.module';
import { BankAccountsModule } from './modules/master/bank-accounts/bank-accounts.module';
import { VerificationDocumentsModule } from './modules/master/verification-documents/verification-documents.module';
import { VendorProductsModule } from './modules/master/vendor-products/vendor-products.module';
import { OrdersModule } from './modules/public/orders/orders.module';
import { OrderPaymentsModule } from './modules/public/order-payments/order-payments.module';
import { VendorProductReviewsModule } from './modules/public/vendor-product-reviews/vendor-product-reviews.module';
import { WeddingPlansModule } from './modules/master/wedding-plans/wedding-plans.module';
import { WeddingTasksModule } from './modules/master/wedding-tasks/wedding-tasks.module';
import { NotificationsModule } from './modules/public/notifications/notifications.module';
import { OrderMessagesModule } from './modules/public/order-messages/order-messages.module';
import { DashboardModule } from './modules/public/dashboard/dashboard.module';
import { validateEnv } from './common/config/env.validation';
import { buildThrottlerOptions } from './common/throttler/throttler.config';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      // Wajib ada semua key penting; secret pendek = peringatan di dev, error di production.
      validate: validateEnv,
    }),

    // Rate limiting: limit global per-IP + limit ketat per (IP + email) di endpoint auth (@StrictThrottle).
    // Storage in-memory — perlu Redis bila backend dijalankan >1 instance.
    ThrottlerModule.forRoot(buildThrottlerOptions()),

    ScheduleModule.forRoot(),

    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      username: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_DATABASE,
      // TLS ke Postgres: DB_SSL=true (default mati agar env lama tetap jalan). DB_SSL_REJECT_UNAUTHORIZED=false
      // hanya untuk server dengan sertifikat self-signed.
      ssl:
        process.env.DB_SSL === 'true'
          ? {
              rejectUnauthorized:
                process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
            }
          : false,
      autoLoadEntities: true,
      synchronize: false,
    }),

    RolesModule,

    UsersModule,

    UserRolesModule,

    AuthModule,

    CryptographyModule,

    CustomerProfileModule,

    VendorProfileModule,

    RegisterModule,

    TermsModule,

    AttachmentModule,

    ParameterModule,

    ContactsModule,

    BankAccountsModule,

    VerificationDocumentsModule,

    VendorProductsModule,

    OrdersModule,

    OrderPaymentsModule,

    VendorProductReviewsModule,

    WeddingPlansModule,

    WeddingTasksModule,

    NotificationsModule,
    OrderMessagesModule,
    DashboardModule,
  ],
  controllers: [],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
