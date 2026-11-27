import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { OrdersService } from './orders.service';
import { Order } from './entities/order.entity';
import { OrderPaymentType, OrderStatus } from './order-status.enum';
import { CustomerProfile } from '../../master/customer-profile/entities/customer-profile.entity';
import { VendorProfile } from '../../master/vendor-profile/entities/vendor-profile.entity';
import { VendorProduct } from '../../master/vendor-products/entities/vendor-product.entity';
import { BankAccount } from '../../master/bank-accounts/entities/bank-account.entity';
import { VendorProductsService } from '../../master/vendor-products/vendor-products.service';
import { OrderPaymentsService } from '../order-payments/order-payments.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CallerContextService } from '../../../common/auth/caller-context.service';
import { AppException } from '../../../common/errors/app-error';

const CUSTOMER = {
  userId: 4,
  isAdmin: false,
  customerProfileId: 2,
  vendorProfileId: null,
};
const VENDOR = {
  userId: 3,
  isAdmin: false,
  customerProfileId: null,
  vendorProfileId: 1,
};
const OTHER_VENDOR = {
  userId: 9,
  isAdmin: false,
  customerProfileId: null,
  vendorProfileId: 77,
};
const ADMIN = {
  userId: 1,
  isAdmin: true,
  customerProfileId: null,
  vendorProfileId: null,
};

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: '50',
    orderNumber: 'PYW-261003-AAAA',
    status: OrderStatus.WAITING_VENDOR_CONFIRMATION,
    totalAmount: 1000,
    rejectReason: null,
    customer: { id: 2, user: { id: 4 } },
    vendor: { id: 1, businessName: 'Kencana', user: { id: 3 } },
    vendorProduct: { id: '10' },
    ...overrides,
  } as unknown as Order;
}

const futureDate = '2999-06-20';

describe('OrdersService', () => {
  let service: OrdersService;

  const orderRepository = {
    findOne: jest.fn(),
    find: jest.fn(),
    findAndCount: jest.fn(),
    update: jest.fn(),
  };
  const customerProfileRepository = { findOne: jest.fn() };
  const vendorProfileRepository = { findOne: jest.fn() };
  const vendorProductRepository = { findOne: jest.fn() };
  const bankAccountRepository = { findOne: jest.fn() };
  const txOrderRepository = {
    count: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
  };
  const manager = {
    getRepository: jest.fn(() => txOrderRepository),
    findOne: jest.fn(),
    find: jest.fn(),
  };
  const dataSource = {
    transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)),
  };
  const orderPaymentsService = {
    createForOrder: jest.fn(),
    findAllByOrder: jest.fn(),
    closeOpenPaymentsForOrder: jest.fn(),
  };
  const notificationsService = { notify: jest.fn() };
  const vendorProductsService = {
    isProductOrderable: jest.fn(),
    countBookedOrders: jest.fn(),
  };
  const callerContextService = { resolve: jest.fn(), assertAdmin: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    dataSource.transaction.mockImplementation(
      (cb: (m: typeof manager) => unknown) => cb(manager),
    );
    manager.getRepository.mockReturnValue(txOrderRepository);
    orderPaymentsService.findAllByOrder.mockResolvedValue([]);

    const moduleRef = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: getRepositoryToken(Order), useValue: orderRepository },
        {
          provide: getRepositoryToken(CustomerProfile),
          useValue: customerProfileRepository,
        },
        {
          provide: getRepositoryToken(VendorProfile),
          useValue: vendorProfileRepository,
        },
        {
          provide: getRepositoryToken(VendorProduct),
          useValue: vendorProductRepository,
        },
        {
          provide: getRepositoryToken(BankAccount),
          useValue: bankAccountRepository,
        },
        { provide: getDataSourceToken(), useValue: dataSource },
        { provide: OrderPaymentsService, useValue: orderPaymentsService },
        { provide: NotificationsService, useValue: notificationsService },
        { provide: VendorProductsService, useValue: vendorProductsService },
        { provide: CallerContextService, useValue: callerContextService },
      ],
    }).compile();
    service = moduleRef.get(OrdersService);
  });

  describe('create (checkout)', () => {
    const dto = {
      vendorProductId: 10,
      eventDate: futureDate,
      eventLocation: 'Jakarta',
      paymentType: OrderPaymentType.DP,
    };

    beforeEach(() => {
      customerProfileRepository.findOne.mockResolvedValue({ id: 2 });
      vendorProductRepository.findOne.mockResolvedValue({
        id: '10',
        name: 'Paket A',
        price: 5000,
        minimumDp: 1000,
        vendor: { id: 1, user: { id: 3 } },
      });
      vendorProductsService.isProductOrderable.mockReturnValue(true);
      bankAccountRepository.findOne.mockResolvedValue({
        id: '5',
        bankName: 'BCA',
        accountNumber: '123',
        accountHolderName: 'Kencana',
      });
      manager.findOne.mockResolvedValue({ id: '10', maxOrdersPerDay: 1 });
      txOrderRepository.count.mockResolvedValue(0);
      txOrderRepository.findOne.mockResolvedValue(null);
      txOrderRepository.create.mockImplementation((value: unknown) => value);
      txOrderRepository.save.mockImplementation((value: object) => ({
        ...value,
        id: '60',
      }));
      vendorProductsService.countBookedOrders.mockResolvedValue(0);
    });

    it('tanggal penuh → 409 DATE_FULL dan order tidak dibuat', async () => {
      vendorProductsService.countBookedOrders.mockResolvedValue(1);

      await expect(service.create(dto, 4)).rejects.toMatchObject({
        response: { statusCode: 409, code: 'DATE_FULL' },
      });
      expect(txOrderRepository.save).not.toHaveBeenCalled();
    });

    it('baris produk dikunci (pessimistic_write) sebelum menghitung kapasitas', async () => {
      vendorProductsService.countBookedOrders.mockResolvedValue(1);
      await expect(service.create(dto, 4)).rejects.toBeInstanceOf(AppException);
      expect(manager.findOne).toHaveBeenCalledWith(
        VendorProduct,
        expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
      );
      expect(vendorProductsService.countBookedOrders).toHaveBeenCalledWith(
        '10',
        futureDate,
        manager,
      );
    });

    it('order aktif ganda untuk produk & tanggal sama → 409 DUPLICATE_ORDER', async () => {
      txOrderRepository.count.mockResolvedValue(1);
      await expect(service.create(dto, 4)).rejects.toMatchObject({
        response: { statusCode: 409, code: 'DUPLICATE_ORDER' },
      });
    });

    it('tanggal lampau → 400 PAST_DATE', async () => {
      await expect(
        service.create({ ...dto, eventDate: '2000-01-01' }, 4),
      ).rejects.toMatchObject({
        response: { statusCode: 400, code: 'PAST_DATE' },
      });
    });

    it('produk tidak bisa dipesan → 400 PRODUCT_UNAVAILABLE', async () => {
      vendorProductsService.isProductOrderable.mockReturnValue(false);
      await expect(service.create(dto, 4)).rejects.toMatchObject({
        response: { statusCode: 400, code: 'PRODUCT_UNAVAILABLE' },
      });
    });

    it('sukses: harga & nominal DP diambil dari produk, bukan body', async () => {
      orderRepository.findOne.mockResolvedValue(
        makeOrder({ id: '60', status: OrderStatus.PENDING_PAYMENT }),
      );
      callerContextService.resolve.mockResolvedValue(CUSTOMER);

      await service.create(dto, 4);

      expect(txOrderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          totalAmount: 5000,
          productPrice: 5000,
          status: OrderStatus.PENDING_PAYMENT,
        }),
      );
      expect(orderPaymentsService.createForOrder).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 1000, installment: 'DP' }),
        manager,
      );
    });
  });

  describe('transisi status & ownership', () => {
    it('vendor pemilik konfirmasi → update atomik WHERE status lama', async () => {
      orderRepository.findOne.mockResolvedValue(makeOrder());
      callerContextService.resolve.mockResolvedValue(VENDOR);
      orderRepository.update.mockResolvedValue({ affected: 1 });

      await service.confirm('50', 3);

      expect(orderRepository.update).toHaveBeenCalledWith(
        { id: '50', status: OrderStatus.WAITING_VENDOR_CONFIRMATION },
        expect.objectContaining({ status: OrderStatus.CONFIRMED }),
      );
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({ actionUrl: '/customer/orders/50' }),
      );
    });

    it('diproses request lain (affected = 0) → 409 ORDER_ALREADY_PROCESSED', async () => {
      orderRepository.findOne.mockResolvedValue(makeOrder());
      callerContextService.resolve.mockResolvedValue(VENDOR);
      orderRepository.update.mockResolvedValue({ affected: 0 });

      await expect(service.confirm('50', 3)).rejects.toMatchObject({
        response: { statusCode: 409, code: 'ORDER_ALREADY_PROCESSED' },
      });
      expect(notificationsService.notify).not.toHaveBeenCalled();
    });

    it('klik konfirmasi kedua kali (status sudah CONFIRMED) → 409', async () => {
      orderRepository.findOne.mockResolvedValue(
        makeOrder({ status: OrderStatus.CONFIRMED }),
      );
      callerContextService.resolve.mockResolvedValue(VENDOR);

      await expect(service.confirm('50', 3)).rejects.toMatchObject({
        response: { statusCode: 409, code: 'ORDER_ALREADY_PROCESSED' },
      });
    });

    it('transisi tidak valid → 400 INVALID_STATUS_TRANSITION', async () => {
      orderRepository.findOne.mockResolvedValue(
        makeOrder({ status: OrderStatus.COMPLETED }),
      );
      callerContextService.resolve.mockResolvedValue(VENDOR);

      await expect(service.start('50', 3)).rejects.toMatchObject({
        response: { statusCode: 400, code: 'INVALID_STATUS_TRANSITION' },
      });
    });

    it('vendor lain tidak boleh konfirmasi → 403', async () => {
      orderRepository.findOne.mockResolvedValue(makeOrder());
      callerContextService.resolve.mockResolvedValue(OTHER_VENDOR);

      await expect(service.confirm('50', 9)).rejects.toMatchObject({
        response: { statusCode: 403, code: 'FORBIDDEN_RESOURCE' },
      });
      expect(orderRepository.update).not.toHaveBeenCalled();
    });

    it('user lain tidak boleh melihat detail order → 403; admin boleh', async () => {
      orderRepository.findOne.mockResolvedValue(makeOrder());

      callerContextService.resolve.mockResolvedValue(OTHER_VENDOR);
      await expect(service.findOne('50', 9)).rejects.toMatchObject({
        response: { statusCode: 403 },
      });

      callerContextService.resolve.mockResolvedValue(ADMIN);
      orderPaymentsService.findAllByOrder.mockResolvedValue([
        { status: 'PAID', amount: 400 },
      ]);
      await expect(service.findOne('50', 1)).resolves.toMatchObject({
        paidAmount: 400,
        outstandingAmount: 600,
      });
    });

    it('resolve-dispute hanya admin', async () => {
      callerContextService.assertAdmin.mockRejectedValue(
        new Error('ADMIN_ONLY'),
      );
      await expect(
        service.resolveDispute('50', { status: OrderStatus.COMPLETED }, 4),
      ).rejects.toThrow('ADMIN_ONLY');
      expect(orderRepository.update).not.toHaveBeenCalled();
    });

    it('customer biasa tidak bisa memaksa filter customerId milik orang lain → 403', async () => {
      callerContextService.resolve.mockResolvedValue(CUSTOMER);
      await expect(
        service.findAll({ customerId: 999 }, 4),
      ).rejects.toMatchObject({
        response: { statusCode: 403 },
      });
    });
  });

  describe('batas waktu konfirmasi customer (7 hari)', () => {
    const NOW = new Date('2026-11-10T10:00:00Z');
    const waiting = (overrides: Partial<Order> = {}) =>
      makeOrder({
        status: OrderStatus.WAITING_CUSTOMER_CONFIRMATION,
        deliveredAt: new Date('2026-11-03T09:00:00Z'),
        ...overrides,
      });

    it('vendor menandai selesai → deliveredAt tercatat', async () => {
      orderRepository.findOne.mockResolvedValue(
        makeOrder({ status: OrderStatus.IN_PROGRESS }),
      );
      callerContextService.resolve.mockResolvedValue(VENDOR);
      orderRepository.update.mockResolvedValue({ affected: 1 });

      await service.deliver('50', 3);

      expect(orderRepository.update).toHaveBeenCalledWith(
        { id: '50', status: OrderStatus.IN_PROGRESS },
        expect.objectContaining({
          status: OrderStatus.WAITING_CUSTOMER_CONFIRMATION,
          deliveredAt: expect.any(Date),
        }),
      );
    });

    it('order lewat 7 hari & lunas → COMPLETED oleh sistem, customer & vendor dinotifikasi', async () => {
      orderRepository.find.mockResolvedValue([waiting()]);
      orderPaymentsService.findAllByOrder.mockResolvedValue([
        { status: 'PAID', amount: 1000 },
      ]);
      orderRepository.update.mockResolvedValue({ affected: 1 });

      const completed = await service.autoCompleteOverdueOrders(NOW);

      expect(completed).toBe(1);
      expect(orderRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: OrderStatus.WAITING_CUSTOMER_CONFIRMATION,
          }),
        }),
      );
      expect(orderRepository.update).toHaveBeenCalledWith(
        { id: '50', status: OrderStatus.WAITING_CUSTOMER_CONFIRMATION },
        expect.objectContaining({
          status: OrderStatus.COMPLETED,
          completedAt: NOW,
          modifiedBy: null,
        }),
      );
      expect(notificationsService.notify).toHaveBeenCalledTimes(2);
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 4,
          type: 'ORDER_AUTO_COMPLETED',
          actionUrl: '/customer/orders/50',
        }),
      );
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 3,
          actionUrl: '/vendor/orders/50',
        }),
      );
    });

    it('batas WHERE deliveredAt tepat 7 hari sebelum sekarang', async () => {
      orderRepository.find.mockResolvedValue([]);

      await service.autoCompleteOverdueOrders(NOW);

      const { where } = orderRepository.find.mock.calls[0][0];
      expect(where.deliveredAt.value).toEqual(new Date('2026-11-03T10:00:00Z'));
    });

    it('masih ada sisa tagihan → dilewati, tidak diubah & tidak ada notifikasi', async () => {
      orderRepository.find.mockResolvedValue([waiting()]);
      orderPaymentsService.findAllByOrder.mockResolvedValue([
        { status: 'PAID', amount: 400 },
      ]);

      await expect(service.autoCompleteOverdueOrders(NOW)).resolves.toBe(0);
      expect(orderRepository.update).not.toHaveBeenCalled();
      expect(notificationsService.notify).not.toHaveBeenCalled();
    });

    it('customer sudah konfirmasi lebih dulu (affected = 0) → dilewati tanpa notifikasi ganda, order lain tetap diproses', async () => {
      orderRepository.find.mockResolvedValue([
        waiting({ id: '50' }),
        waiting({ id: '51', orderNumber: 'PYW-261003-BBBB' }),
      ]);
      orderPaymentsService.findAllByOrder.mockResolvedValue([
        { status: 'PAID', amount: 1000 },
      ]);
      orderRepository.update
        .mockResolvedValueOnce({ affected: 0 })
        .mockResolvedValueOnce({ affected: 1 });

      await expect(service.autoCompleteOverdueOrders(NOW)).resolves.toBe(1);
      expect(notificationsService.notify).toHaveBeenCalledTimes(2);
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({ referenceId: '51' }),
      );
    });

    it('detail order menampilkan autoCompleteAt = deliveredAt + 7 hari hanya saat menunggu konfirmasi', async () => {
      callerContextService.resolve.mockResolvedValue(CUSTOMER);

      orderRepository.findOne.mockResolvedValue(waiting());
      await expect(service.findOne('50', 4)).resolves.toMatchObject({
        autoCompleteAt: new Date('2026-11-10T09:00:00Z'),
      });

      orderRepository.findOne.mockResolvedValue(
        waiting({ status: OrderStatus.COMPLETED }),
      );
      await expect(service.findOne('50', 4)).resolves.toMatchObject({
        autoCompleteAt: null,
      });
    });
  });

  describe('createRemainingPayment', () => {
    it('tagihan pelunasan kedua (klik ganda) → 409 PAYMENT_ALREADY_PROCESSED', async () => {
      orderRepository.findOne.mockResolvedValue(
        makeOrder({ status: OrderStatus.CONFIRMED }),
      );
      callerContextService.resolve.mockResolvedValue(CUSTOMER);
      vendorProfileRepository.findOne.mockResolvedValue({
        id: 1,
        user: { id: 3 },
      });
      bankAccountRepository.findOne.mockResolvedValue({ id: '5' });
      manager.findOne.mockResolvedValue({ id: '50' });
      manager.find.mockResolvedValue([
        { installment: 'DP', status: 'PAID', amount: 400 },
        { installment: 'REMAINING', status: 'WAITING_PAYMENT', amount: 600 },
      ]);

      await expect(
        service.createRemainingPayment('50', 4),
      ).rejects.toMatchObject({
        response: { statusCode: 409, code: 'PAYMENT_ALREADY_PROCESSED' },
      });
      expect(orderPaymentsService.createForOrder).not.toHaveBeenCalled();
    });

    it('order sudah dibatalkan → 400 ORDER_CLOSED', async () => {
      orderRepository.findOne.mockResolvedValue(
        makeOrder({ status: OrderStatus.CANCELLED }),
      );
      callerContextService.resolve.mockResolvedValue(CUSTOMER);

      await expect(
        service.createRemainingPayment('50', 4),
      ).rejects.toMatchObject({
        response: { statusCode: 400, code: 'ORDER_CLOSED' },
      });
      expect(orderPaymentsService.createForOrder).not.toHaveBeenCalled();
    });
  });

  describe('confirm sebelum pembayaran awal diverifikasi', () => {
    it('order PENDING_PAYMENT → 400 dengan pesan yang menjelaskan DP belum diverifikasi', async () => {
      orderRepository.findOne.mockResolvedValue(
        makeOrder({ status: OrderStatus.PENDING_PAYMENT }),
      );
      callerContextService.resolve.mockResolvedValue(VENDOR);

      const error = await service
        .confirm('50', 3)
        .catch((e: AppException) => e);
      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).getResponse()).toMatchObject({
        statusCode: 400,
        code: 'INVALID_STATUS_TRANSITION',
      });
      expect((error as AppException).message).toContain('belum diverifikasi');
      expect(orderRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('cancel (customer)', () => {
    it('masih ada bukti yang diperiksa vendor → 409 PAYMENT_IN_REVIEW, status order tidak berubah', async () => {
      orderRepository.findOne.mockResolvedValue(
        makeOrder({ status: OrderStatus.PENDING_PAYMENT }),
      );
      callerContextService.resolve.mockResolvedValue(CUSTOMER);
      orderPaymentsService.closeOpenPaymentsForOrder.mockResolvedValue({
        waitingVerificationCount: 1,
      });

      await expect(
        service.cancel('50', { reason: 'Ganti konsep' }, 4),
      ).rejects.toMatchObject({
        response: { statusCode: 409, code: 'PAYMENT_IN_REVIEW' },
      });
      expect(txOrderRepository.update).not.toHaveBeenCalled();
      expect(notificationsService.notify).not.toHaveBeenCalled();
    });

    it('sukses: tagihan terbuka ditutup dalam transaksi, status diubah atomik, vendor dinotifikasi', async () => {
      orderRepository.findOne.mockResolvedValue(
        makeOrder({ status: OrderStatus.CONFIRMED }),
      );
      callerContextService.resolve.mockResolvedValue(CUSTOMER);
      orderPaymentsService.closeOpenPaymentsForOrder.mockResolvedValue({
        waitingVerificationCount: 0,
      });
      txOrderRepository.update.mockResolvedValue({ affected: 1 });
      orderPaymentsService.findAllByOrder.mockResolvedValue([
        { installment: 'DP', status: 'PAID', amount: 400 },
      ]);

      const result = await service.cancel('50', { reason: 'Acara diundur' }, 4);

      expect(
        orderPaymentsService.closeOpenPaymentsForOrder,
      ).toHaveBeenCalledWith('50', '4', manager);
      expect(txOrderRepository.update).toHaveBeenCalledWith(
        { id: '50', status: OrderStatus.CONFIRMED },
        expect.objectContaining({
          status: OrderStatus.CANCELLED,
          rejectReason: 'Acara diundur',
        }),
      );
      expect(orderRepository.update).not.toHaveBeenCalled();
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 3,
          type: 'ORDER_CANCELLED_BY_CUSTOMER',
          actionUrl: '/vendor/orders/50',
        }),
      );
      // DP yang sudah dibayar tetap tercatat, tapi order batal tidak punya sisa tagihan lagi.
      expect(result).toMatchObject({ paidAmount: 400, outstandingAmount: 0 });
    });

    it('vendor tidak boleh membatalkan lewat endpoint customer → 403', async () => {
      orderRepository.findOne.mockResolvedValue(
        makeOrder({ status: OrderStatus.CONFIRMED }),
      );
      callerContextService.resolve.mockResolvedValue(VENDOR);

      await expect(service.cancel('50', {}, 3)).rejects.toMatchObject({
        response: { statusCode: 403 },
      });
      expect(
        orderPaymentsService.closeOpenPaymentsForOrder,
      ).not.toHaveBeenCalled();
    });
  });
});
