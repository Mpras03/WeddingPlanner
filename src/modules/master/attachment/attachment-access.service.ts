import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { VendorProduct } from '../vendor-products/entities/vendor-product.entity';
import { VerificationDocument } from '../verification-documents/entities/verification-document.entity';
import { Order } from '../../public/orders/entities/order.entity';
import { OrderPayment } from '../../public/order-payments/entities/order-payment.entity';
import { OrderMessage } from '../../public/order-messages/entities/order-message.entity';
import { VendorProductReview } from '../../public/vendor-product-reviews/entities/vendor-product-review.entity';
import {
  CallerContext,
  CallerContextService,
} from '../../../common/auth/caller-context.service';
import { appForbidden } from '../../../common/errors/app-error';

export interface AttachmentReference {
  referenceTable: string;
  referenceId: number;
  createdBy?: string | null;
}

// Attachment yang memang ditampilkan ke publik (halaman toko, marketplace, ulasan) —
// boleh DIBACA siapa saja yang login. Menulis tetap hanya pemiliknya.
const PUBLIC_READ_TABLES = new Set([
  'vendor_profiles',
  'vendor_products',
  'vendor_product_reviews',
]);

// Lampiran transaksi hanya boleh dibuat lewat endpoint khususnya (upload bukti bayar, kirim chat)
// supaya histori & status tetap konsisten — endpoint generik /attachments hanya untuk admin.
const TRANSACTION_TABLES = new Set(['order_payments', 'order_messages']);

// Aturan akses attachment per tabel referensi. Dipakai oleh AttachmentController (endpoint generik
// /attachments); service lain yang memanggil AttachmentService langsung sudah memvalidasi
// kepemilikan di modulnya sendiri.
//
//   Tabel                   | Baca                                         | Tulis (upload/ubah/hapus)
//   vendor_profiles         | semua user login                             | pemilik profil / admin
//   vendor_products         | semua user login                             | vendor pemilik produk / admin
//   vendor_product_reviews  | semua user login                             | customer penulis ulasan / admin
//   customer_profiles       | pemilik / vendor yang punya order dgn dia / admin | pemilik / admin
//   verification_documents  | pemilik dokumen / admin                      | pemilik dokumen / admin
//   order_payments          | customer & vendor order tsb / admin          | admin (upload lewat endpoint proof)
//   order_messages          | customer & vendor order tsb / admin          | admin (kirim lewat endpoint chat)
//   tabel lain              | pengunggah / admin                           | pengunggah / admin
@Injectable()
export class AttachmentAccessService {
  constructor(
    @InjectRepository(VendorProduct)
    private readonly vendorProductRepository: Repository<VendorProduct>,

    @InjectRepository(VerificationDocument)
    private readonly verificationDocumentRepository: Repository<VerificationDocument>,

    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,

    @InjectRepository(OrderPayment)
    private readonly orderPaymentRepository: Repository<OrderPayment>,

    @InjectRepository(OrderMessage)
    private readonly orderMessageRepository: Repository<OrderMessage>,

    @InjectRepository(VendorProductReview)
    private readonly vendorProductReviewRepository: Repository<VendorProductReview>,

    private readonly callerContextService: CallerContextService,
  ) {}

  // List hanya boleh untuk satu referensi spesifik (admin bebas) — mencegah enumerasi semua lampiran.
  async assertCanList(
    query: { referenceTable?: string; referenceId?: number },
    requestUserId: number | null,
  ): Promise<void> {
    const caller = await this.callerContextService.resolve(requestUserId);
    if (caller.isAdmin) {
      return;
    }
    if (!query.referenceTable || !query.referenceId) {
      throw new BadRequestException(
        'referenceTable dan referenceId wajib diisi',
      );
    }
    await this.assertAccess(
      { referenceTable: query.referenceTable, referenceId: query.referenceId },
      caller,
      'read',
      // Lampiran tabel tak dikenal hanya terlihat oleh pengunggahnya — list difilter di controller.
      true,
    );
  }

  async assertCanRead(
    reference: AttachmentReference,
    requestUserId: number | null,
  ): Promise<void> {
    const caller = await this.callerContextService.resolve(requestUserId);
    await this.assertAccess(reference, caller, 'read');
  }

  async assertCanWrite(
    reference: AttachmentReference,
    requestUserId: number | null,
  ): Promise<void> {
    const caller = await this.callerContextService.resolve(requestUserId);
    await this.assertAccess(reference, caller, 'write');
  }

  private async assertAccess(
    reference: AttachmentReference,
    caller: CallerContext,
    mode: 'read' | 'write',
    listingUnknownTable = false,
  ): Promise<void> {
    if (caller.isAdmin) {
      return;
    }
    const allowed = await this.isAllowed(
      reference,
      caller,
      mode,
      listingUnknownTable,
    );
    if (!allowed) {
      throw appForbidden('Anda tidak berhak mengakses lampiran ini');
    }
  }

  private async isAllowed(
    { referenceTable, referenceId, createdBy }: AttachmentReference,
    caller: CallerContext,
    mode: 'read' | 'write',
    listingUnknownTable: boolean,
  ): Promise<boolean> {
    if (caller.userId === null) {
      return false;
    }
    if (mode === 'read' && PUBLIC_READ_TABLES.has(referenceTable)) {
      return true;
    }
    if (mode === 'write' && TRANSACTION_TABLES.has(referenceTable)) {
      return false;
    }

    switch (referenceTable) {
      case 'vendor_profiles':
        return (
          caller.vendorProfileId !== null &&
          caller.vendorProfileId === Number(referenceId)
        );

      case 'vendor_products': {
        const product = await this.vendorProductRepository.findOne({
          where: { id: String(referenceId) },
          relations: { vendor: true },
        });
        return !!product && caller.vendorProfileId === product.vendor?.id;
      }

      case 'vendor_product_reviews': {
        const review = await this.vendorProductReviewRepository.findOne({
          where: { id: String(referenceId) },
          relations: { customer: true },
        });
        return !!review && caller.customerProfileId === review.customer?.id;
      }

      case 'customer_profiles': {
        if (caller.customerProfileId === Number(referenceId)) {
          return true;
        }
        // Vendor boleh melihat foto customer yang pernah memesan ke tokonya (mis. di detail/chat pesanan).
        if (mode === 'read' && caller.vendorProfileId !== null) {
          const orders = await this.orderRepository.count({
            where: {
              customer: { id: Number(referenceId) },
              vendor: { id: caller.vendorProfileId },
            },
          });
          return orders > 0;
        }
        return false;
      }

      case 'verification_documents': {
        const document = await this.verificationDocumentRepository.findOne({
          where: { id: String(referenceId) },
          relations: { user: true },
        });
        return (
          !!document && Number(document.user?.id) === Number(caller.userId)
        );
      }

      case 'order_payments': {
        const payment = await this.orderPaymentRepository.findOne({
          where: { id: String(referenceId) },
          relations: { order: { customer: true, vendor: true } },
        });
        return !!payment && this.isOrderParticipant(payment.order, caller);
      }

      case 'order_messages': {
        const message = await this.orderMessageRepository.findOne({
          where: { id: String(referenceId) },
          relations: { order: { customer: true, vendor: true } },
        });
        return !!message && this.isOrderParticipant(message.order, caller);
      }

      default:
        // Tabel yang tidak dikenal: hanya pengunggahnya. Saat list, kepemilikan per item
        // dicek setelah data diambil (lihat filterVisible).
        if (listingUnknownTable) {
          return true;
        }
        return !!createdBy && createdBy === String(caller.userId);
    }
  }

  // Untuk list tabel tak dikenal: buang item yang bukan unggahan caller (admin melihat semua).
  async filterVisible<T extends AttachmentReference>(
    items: T[],
    requestUserId: number | null,
  ): Promise<T[]> {
    const caller = await this.callerContextService.resolve(requestUserId);
    if (caller.isAdmin) {
      return items;
    }
    return items.filter(
      (item) =>
        this.isKnownTable(item.referenceTable) ||
        (!!item.createdBy && item.createdBy === String(caller.userId)),
    );
  }

  private isKnownTable(referenceTable: string): boolean {
    return [
      'vendor_profiles',
      'vendor_products',
      'vendor_product_reviews',
      'customer_profiles',
      'verification_documents',
      'order_payments',
      'order_messages',
    ].includes(referenceTable);
  }

  private isOrderParticipant(
    order: Order | undefined,
    caller: CallerContext,
  ): boolean {
    if (!order) {
      return false;
    }
    return (
      (caller.customerProfileId !== null &&
        caller.customerProfileId === order.customer?.id) ||
      (caller.vendorProfileId !== null &&
        caller.vendorProfileId === order.vendor?.id)
    );
  }
}
