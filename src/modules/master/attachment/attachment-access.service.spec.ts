import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { AttachmentAccessService } from './attachment-access.service';
import { VendorProduct } from '../vendor-products/entities/vendor-product.entity';
import { VerificationDocument } from '../verification-documents/entities/verification-document.entity';
import { Order } from '../../public/orders/entities/order.entity';
import { OrderPayment } from '../../public/order-payments/entities/order-payment.entity';
import { OrderMessage } from '../../public/order-messages/entities/order-message.entity';
import { VendorProductReview } from '../../public/vendor-product-reviews/entities/vendor-product-review.entity';
import { CallerContextService } from '../../../common/auth/caller-context.service';

const ADMIN = {
  userId: 1,
  isAdmin: true,
  customerProfileId: null,
  vendorProfileId: null,
};
const VENDOR = {
  userId: 3,
  isAdmin: false,
  customerProfileId: null,
  vendorProfileId: 1,
};
const CUSTOMER = {
  userId: 4,
  isAdmin: false,
  customerProfileId: 2,
  vendorProfileId: null,
};
const STRANGER = {
  userId: 9,
  isAdmin: false,
  customerProfileId: 99,
  vendorProfileId: 77,
};

const forbidden = { response: { statusCode: 403, code: 'FORBIDDEN_RESOURCE' } };

describe('AttachmentAccessService', () => {
  let service: AttachmentAccessService;
  const vendorProductRepository = { findOne: jest.fn() };
  const verificationDocumentRepository = { findOne: jest.fn() };
  const orderRepository = { count: jest.fn() };
  const orderPaymentRepository = { findOne: jest.fn() };
  const orderMessageRepository = { findOne: jest.fn() };
  const reviewRepository = { findOne: jest.fn() };
  const callerContextService = { resolve: jest.fn() };

  const as = (caller: object) =>
    callerContextService.resolve.mockResolvedValue(caller);
  const order = { customer: { id: 2 }, vendor: { id: 1 } };

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttachmentAccessService,
        {
          provide: getRepositoryToken(VendorProduct),
          useValue: vendorProductRepository,
        },
        {
          provide: getRepositoryToken(VerificationDocument),
          useValue: verificationDocumentRepository,
        },
        { provide: getRepositoryToken(Order), useValue: orderRepository },
        {
          provide: getRepositoryToken(OrderPayment),
          useValue: orderPaymentRepository,
        },
        {
          provide: getRepositoryToken(OrderMessage),
          useValue: orderMessageRepository,
        },
        {
          provide: getRepositoryToken(VendorProductReview),
          useValue: reviewRepository,
        },
        { provide: CallerContextService, useValue: callerContextService },
      ],
    }).compile();
    service = moduleRef.get(AttachmentAccessService);
  });

  describe('bukti pembayaran & gambar chat (data transaksi)', () => {
    beforeEach(() => {
      orderPaymentRepository.findOne.mockResolvedValue({ order });
      orderMessageRepository.findOne.mockResolvedValue({ order });
    });

    it.each([
      ['customer pesanan', CUSTOMER],
      ['vendor pesanan', VENDOR],
      ['admin', ADMIN],
    ])('%s boleh membaca', async (_label, caller) => {
      as(caller);
      await expect(
        service.assertCanRead(
          { referenceTable: 'order_payments', referenceId: 7 },
          caller.userId,
        ),
      ).resolves.toBeUndefined();
      await expect(
        service.assertCanRead(
          { referenceTable: 'order_messages', referenceId: 15 },
          caller.userId,
        ),
      ).resolves.toBeUndefined();
    });

    it('user lain tidak boleh membaca → 403', async () => {
      as(STRANGER);
      await expect(
        service.assertCanRead(
          { referenceTable: 'order_payments', referenceId: 7 },
          9,
        ),
      ).rejects.toMatchObject(forbidden);
      await expect(
        service.assertCanRead(
          { referenceTable: 'order_messages', referenceId: 15 },
          9,
        ),
      ).rejects.toMatchObject(forbidden);
    });

    it('upload/hapus lewat endpoint generik ditolak bahkan untuk pemilik pesanan', async () => {
      as(CUSTOMER);
      await expect(
        service.assertCanWrite(
          { referenceTable: 'order_payments', referenceId: 7 },
          4,
        ),
      ).rejects.toMatchObject(forbidden);
      as(VENDOR);
      await expect(
        service.assertCanWrite(
          { referenceTable: 'order_messages', referenceId: 15 },
          3,
        ),
      ).rejects.toMatchObject(forbidden);
    });
  });

  describe('lampiran publik (toko, produk, ulasan)', () => {
    it('semua user login boleh membaca', async () => {
      as(STRANGER);
      for (const referenceTable of [
        'vendor_profiles',
        'vendor_products',
        'vendor_product_reviews',
      ]) {
        await expect(
          service.assertCanRead({ referenceTable, referenceId: 1 }, 9),
        ).resolves.toBeUndefined();
      }
    });

    it('hanya pemilik yang boleh menulis', async () => {
      as(VENDOR);
      await expect(
        service.assertCanWrite(
          { referenceTable: 'vendor_profiles', referenceId: 1 },
          3,
        ),
      ).resolves.toBeUndefined();
      await expect(
        service.assertCanWrite(
          { referenceTable: 'vendor_profiles', referenceId: 2 },
          3,
        ),
      ).rejects.toMatchObject(forbidden);

      vendorProductRepository.findOne.mockResolvedValue({ vendor: { id: 77 } });
      await expect(
        service.assertCanWrite(
          { referenceTable: 'vendor_products', referenceId: 5 },
          3,
        ),
      ).rejects.toMatchObject(forbidden);

      as(CUSTOMER);
      reviewRepository.findOne.mockResolvedValue({ customer: { id: 2 } });
      await expect(
        service.assertCanWrite(
          { referenceTable: 'vendor_product_reviews', referenceId: 8 },
          4,
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('foto customer & dokumen verifikasi', () => {
    it('foto customer: pemilik & vendor yang pernah menerima pesanannya boleh baca; vendor lain tidak', async () => {
      as(CUSTOMER);
      await expect(
        service.assertCanRead(
          { referenceTable: 'customer_profiles', referenceId: 2 },
          4,
        ),
      ).resolves.toBeUndefined();

      as(VENDOR);
      orderRepository.count.mockResolvedValue(1);
      await expect(
        service.assertCanRead(
          { referenceTable: 'customer_profiles', referenceId: 2 },
          3,
        ),
      ).resolves.toBeUndefined();
      await expect(
        service.assertCanWrite(
          { referenceTable: 'customer_profiles', referenceId: 2 },
          3,
        ),
      ).rejects.toMatchObject(forbidden);

      as(STRANGER);
      orderRepository.count.mockResolvedValue(0);
      await expect(
        service.assertCanRead(
          { referenceTable: 'customer_profiles', referenceId: 2 },
          9,
        ),
      ).rejects.toMatchObject(forbidden);
    });

    it('dokumen verifikasi hanya pemilik & admin', async () => {
      verificationDocumentRepository.findOne.mockResolvedValue({
        user: { id: 3 },
      });
      as(VENDOR);
      await expect(
        service.assertCanRead(
          { referenceTable: 'verification_documents', referenceId: 1 },
          3,
        ),
      ).resolves.toBeUndefined();
      as(CUSTOMER);
      await expect(
        service.assertCanRead(
          { referenceTable: 'verification_documents', referenceId: 1 },
          4,
        ),
      ).rejects.toMatchObject(forbidden);
      as(ADMIN);
      await expect(
        service.assertCanRead(
          { referenceTable: 'verification_documents', referenceId: 1 },
          1,
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('tabel tak dikenal & list', () => {
    it('hanya pengunggah atau admin', async () => {
      as(CUSTOMER);
      await expect(
        service.assertCanRead(
          { referenceTable: 'vendor_profile', referenceId: 1, createdBy: '4' },
          4,
        ),
      ).resolves.toBeUndefined();
      await expect(
        service.assertCanRead(
          { referenceTable: 'vendor_profile', referenceId: 1, createdBy: '3' },
          4,
        ),
      ).rejects.toMatchObject(forbidden);
    });

    it('list non-admin wajib referenceTable & referenceId', async () => {
      as(CUSTOMER);
      await expect(service.assertCanList({}, 4)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      as(ADMIN);
      await expect(service.assertCanList({}, 1)).resolves.toBeUndefined();
    });

    it('filterVisible membuang lampiran tabel tak dikenal milik orang lain', async () => {
      as(CUSTOMER);
      const items = [
        { referenceTable: 'vendor_profiles', referenceId: 1, createdBy: '3' },
        { referenceTable: 'vendor_profile', referenceId: 1, createdBy: '3' },
        { referenceTable: 'vendor_profile', referenceId: 1, createdBy: '4' },
      ];
      await expect(service.filterVisible(items, 4)).resolves.toEqual([
        items[0],
        items[2],
      ]);
    });

    it('tanpa login → 403', async () => {
      as({
        userId: null,
        isAdmin: false,
        customerProfileId: null,
        vendorProfileId: null,
      });
      await expect(
        service.assertCanRead(
          { referenceTable: 'vendor_products', referenceId: 1 },
          null,
        ),
      ).rejects.toMatchObject(forbidden);
    });
  });
});
