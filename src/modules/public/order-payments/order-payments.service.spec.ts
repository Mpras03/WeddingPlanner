import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { OrderPaymentsService } from './order-payments.service';
import { OrderPayment } from './entities/order-payment.entity';
import { OrderPaymentProof } from './entities/order-payment-proof.entity';
import { OrderPaymentStatus } from './order-payment.enum';
import { Order } from '../orders/entities/order.entity';
import { OrderStatus } from '../orders/order-status.enum';
import { AttachmentService } from '../../master/attachment/attachment.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CallerContextService } from '../../../common/auth/caller-context.service';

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
const NOBODY = {
  userId: 50,
  isAdmin: false,
  customerProfileId: null,
  vendorProfileId: null,
};

function makePayment(status: OrderPaymentStatus): OrderPayment {
  return {
    id: '7',
    status,
    amount: 1000,
    rejectReason: null,
    paidAt: null,
    verifiedAt: null,
    order: {
      id: '50',
      orderNumber: 'PYW-261003-AAAA',
      customer: { id: 2, user: { id: 4 } },
      vendor: { id: 1, user: { id: 3 } },
    },
  } as unknown as OrderPayment;
}

const file = {
  originalname: 'bukti.jpg',
  mimetype: 'image/jpeg',
  buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  size: 4,
} as Express.Multer.File;

describe('OrderPaymentsService', () => {
  let service: OrderPaymentsService;

  const orderPaymentRepository = {
    findOne: jest.fn(),
    find: jest.fn(),
    findAndCount: jest.fn(),
  };
  const proofRepository = { find: jest.fn() };
  const manager = {
    update: jest.fn(),
    save: jest.fn(),
    create: jest.fn((_entity: unknown, value: unknown) => value),
    findOne: jest.fn(),
  };
  const dataSource = {
    transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)),
  };
  const attachmentService = {
    create: jest.fn(),
    remove: jest.fn(),
    findAll: jest.fn(),
  };
  const notificationsService = { notify: jest.fn() };
  const callerContextService = { resolve: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    dataSource.transaction.mockImplementation(
      (cb: (m: typeof manager) => unknown) => cb(manager),
    );
    manager.create.mockImplementation(
      (_entity: unknown, value: unknown) => value,
    );
    proofRepository.find.mockResolvedValue([]);
    attachmentService.findAll.mockResolvedValue({ data: [] });
    attachmentService.create.mockResolvedValue({ id: '900' });
    attachmentService.remove.mockResolvedValue(undefined);

    const moduleRef = await Test.createTestingModule({
      providers: [
        OrderPaymentsService,
        {
          provide: getRepositoryToken(OrderPayment),
          useValue: orderPaymentRepository,
        },
        {
          provide: getRepositoryToken(OrderPaymentProof),
          useValue: proofRepository,
        },
        { provide: getDataSourceToken(), useValue: dataSource },
        { provide: AttachmentService, useValue: attachmentService },
        { provide: NotificationsService, useValue: notificationsService },
        { provide: CallerContextService, useValue: callerContextService },
      ],
    }).compile();
    service = moduleRef.get(OrderPaymentsService);
  });

  describe('submitProof', () => {
    it('bukti lama TIDAK dihapus; bukti baru dicatat sebagai histori WAITING_VERIFICATION', async () => {
      orderPaymentRepository.findOne.mockResolvedValue(
        makePayment(OrderPaymentStatus.REJECTED),
      );
      callerContextService.resolve.mockResolvedValue(CUSTOMER);
      manager.update.mockResolvedValue({ affected: 1 });

      await service.submitProof('7', file, 4);

      expect(attachmentService.remove).not.toHaveBeenCalled();
      expect(manager.save).toHaveBeenCalledWith(
        expect.objectContaining({
          attachmentId: '900',
          status: OrderPaymentStatus.WAITING_VERIFICATION,
        }),
      );
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 3, actionUrl: '/vendor/orders/50' }),
      );
    });

    it('double submit (affected = 0) → 409 dan file yang baru diupload dibersihkan', async () => {
      orderPaymentRepository.findOne.mockResolvedValue(
        makePayment(OrderPaymentStatus.WAITING_PAYMENT),
      );
      callerContextService.resolve.mockResolvedValue(CUSTOMER);
      manager.update.mockResolvedValue({ affected: 0 });

      await expect(service.submitProof('7', file, 4)).rejects.toMatchObject({
        response: { statusCode: 409, code: 'PAYMENT_ALREADY_PROCESSED' },
      });
      expect(attachmentService.remove).toHaveBeenCalledWith('900');
    });

    it('bukan customer pemilik → 403, file tidak diupload', async () => {
      orderPaymentRepository.findOne.mockResolvedValue(
        makePayment(OrderPaymentStatus.WAITING_PAYMENT),
      );
      callerContextService.resolve.mockResolvedValue(VENDOR);

      await expect(service.submitProof('7', file, 3)).rejects.toMatchObject({
        response: { statusCode: 403 },
      });
      expect(attachmentService.create).not.toHaveBeenCalled();
    });

    it('pembayaran sudah PAID → 409 PAYMENT_ALREADY_PROCESSED', async () => {
      orderPaymentRepository.findOne.mockResolvedValue(
        makePayment(OrderPaymentStatus.PAID),
      );
      callerContextService.resolve.mockResolvedValue(CUSTOMER);

      await expect(service.submitProof('7', file, 4)).rejects.toMatchObject({
        response: { statusCode: 409, code: 'PAYMENT_ALREADY_PROCESSED' },
      });
    });

    it('file bukan gambar/PDF (isi tidak cocok) → 400 INVALID_FILE_TYPE, file tidak diupload', async () => {
      orderPaymentRepository.findOne.mockResolvedValue(
        makePayment(OrderPaymentStatus.WAITING_PAYMENT),
      );
      callerContextService.resolve.mockResolvedValue(CUSTOMER);
      const fakeImage = {
        ...file,
        buffer: Buffer.from('bukan gambar'),
      } as Express.Multer.File;

      await expect(
        service.submitProof('7', fakeImage, 4),
      ).rejects.toMatchObject({
        response: { statusCode: 400, code: 'INVALID_FILE_TYPE' },
      });
      expect(attachmentService.create).not.toHaveBeenCalled();
    });

    it('order sudah dibatalkan → 400 ORDER_CLOSED, file tidak diupload', async () => {
      const payment = makePayment(OrderPaymentStatus.WAITING_PAYMENT);
      payment.order.status = OrderStatus.CANCELLED;
      orderPaymentRepository.findOne.mockResolvedValue(payment);
      callerContextService.resolve.mockResolvedValue(CUSTOMER);

      await expect(service.submitProof('7', file, 4)).rejects.toMatchObject({
        response: { statusCode: 400, code: 'ORDER_CLOSED' },
      });
      expect(attachmentService.create).not.toHaveBeenCalled();
    });

    it('file lebih dari 5 MB → 400 FILE_TOO_LARGE', async () => {
      orderPaymentRepository.findOne.mockResolvedValue(
        makePayment(OrderPaymentStatus.WAITING_PAYMENT),
      );
      callerContextService.resolve.mockResolvedValue(CUSTOMER);
      const bigFile: Express.Multer.File = {
        ...file,
        size: 5 * 1024 * 1024 + 1,
      };

      await expect(service.submitProof('7', bigFile, 4)).rejects.toMatchObject({
        response: { statusCode: 400, code: 'FILE_TOO_LARGE' },
      });
      expect(attachmentService.create).not.toHaveBeenCalled();
    });
  });

  describe('verify / reject', () => {
    beforeEach(() => {
      orderPaymentRepository.findOne.mockResolvedValue(
        makePayment(OrderPaymentStatus.WAITING_VERIFICATION),
      );
      manager.update.mockResolvedValue({ affected: 1 });
      manager.findOne.mockResolvedValue({
        id: '30',
        status: OrderPaymentStatus.WAITING_VERIFICATION,
      });
    });

    it('vendor pemilik order boleh verifikasi; order dimajukan & proof terakhir jadi PAID', async () => {
      callerContextService.resolve.mockResolvedValue(VENDOR);

      await service.verify('7', 3);

      expect(manager.update).toHaveBeenCalledWith(
        OrderPayment,
        { id: '7', status: OrderPaymentStatus.WAITING_VERIFICATION },
        expect.objectContaining({ status: OrderPaymentStatus.PAID }),
      );
      expect(manager.update).toHaveBeenCalledWith(
        Order,
        { id: '50', status: OrderStatus.PENDING_PAYMENT },
        expect.objectContaining({
          status: OrderStatus.WAITING_VENDOR_CONFIRMATION,
        }),
      );
      expect(manager.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: '30', status: OrderPaymentStatus.PAID }),
      );
    });

    it('admin boleh verifikasi', async () => {
      callerContextService.resolve.mockResolvedValue(ADMIN);
      await expect(service.verify('7', 1)).resolves.toBeDefined();
    });

    it.each([
      ['vendor lain', OTHER_VENDOR],
      ['customer', CUSTOMER],
    ])('%s tidak boleh verifikasi → 403', async (_label, caller) => {
      callerContextService.resolve.mockResolvedValue(caller);
      await expect(service.verify('7', caller.userId)).rejects.toMatchObject({
        response: { statusCode: 403 },
      });
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('verifikasi kedua kali (affected = 0) → 409 PAYMENT_ALREADY_PROCESSED', async () => {
      callerContextService.resolve.mockResolvedValue(VENDOR);
      manager.update.mockResolvedValue({ affected: 0 });

      await expect(service.verify('7', 3)).rejects.toMatchObject({
        response: { statusCode: 409, code: 'PAYMENT_ALREADY_PROCESSED' },
      });
      expect(notificationsService.notify).not.toHaveBeenCalled();
    });

    it('reject menyimpan alasan di pembayaran & di proof terakhir', async () => {
      callerContextService.resolve.mockResolvedValue(VENDOR);

      await service.reject('7', { rejectReason: 'Nominal kurang' }, 3);

      expect(manager.update).toHaveBeenCalledWith(
        OrderPayment,
        { id: '7', status: OrderPaymentStatus.WAITING_VERIFICATION },
        expect.objectContaining({
          status: OrderPaymentStatus.REJECTED,
          rejectReason: 'Nominal kurang',
        }),
      );
      expect(manager.save).toHaveBeenCalledWith(
        expect.objectContaining({
          status: OrderPaymentStatus.REJECTED,
          rejectReason: 'Nominal kurang',
        }),
      );
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 4,
          actionUrl: '/customer/orders/50',
        }),
      );
    });
  });

  describe('histori bukti & scope list', () => {
    it('proofs[] terbaru dulu dan proofAttachmentId = bukti terbaru', async () => {
      orderPaymentRepository.findOne.mockResolvedValue(
        makePayment(OrderPaymentStatus.WAITING_VERIFICATION),
      );
      callerContextService.resolve.mockResolvedValue(CUSTOMER);
      proofRepository.find.mockResolvedValue([
        {
          id: '2',
          attachmentId: '901',
          status: 'WAITING_VERIFICATION',
          rejectReason: null,
          submittedAt: new Date(),
          reviewedAt: null,
        },
        {
          id: '1',
          attachmentId: '900',
          status: 'REJECTED',
          rejectReason: 'Buram',
          submittedAt: new Date(),
          reviewedAt: new Date(),
        },
      ]);

      const result = await service.findOne('7', 4);

      expect(result.proofAttachmentId).toBe('901');
      expect(result.proofs).toHaveLength(2);
      expect(result.proofs[1]).toMatchObject({
        status: 'REJECTED',
        rejectReason: 'Buram',
      });
    });

    it('data lama tanpa baris proof → histori disintesis dari attachment', async () => {
      const payment = makePayment(OrderPaymentStatus.REJECTED);
      payment.rejectReason = 'Salah rekening';
      orderPaymentRepository.findOne.mockResolvedValue(payment);
      callerContextService.resolve.mockResolvedValue(VENDOR);
      attachmentService.findAll.mockResolvedValue({
        data: [{ id: '800', createdAt: new Date() }],
      });

      const result = await service.findOne('7', 3);
      expect(result.proofs).toEqual([
        expect.objectContaining({
          id: null,
          attachmentId: '800',
          rejectReason: 'Salah rekening',
        }),
      ]);
    });

    it('user tanpa profile & bukan admin → list kosong tanpa query', async () => {
      callerContextService.resolve.mockResolvedValue(NOBODY);
      await expect(service.findAll({}, 50)).resolves.toEqual({
        data: [],
        total: 0,
        pageNumber: 1,
        pageSize: 10,
      });
      expect(orderPaymentRepository.findAndCount).not.toHaveBeenCalled();
    });

    it('vendor hanya melihat pembayaran order miliknya', async () => {
      callerContextService.resolve.mockResolvedValue(VENDOR);
      orderPaymentRepository.findAndCount.mockResolvedValue([[], 0]);

      await service.findAll({}, 3);

      expect(orderPaymentRepository.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({ where: [{ order: { vendor: { id: 1 } } }] }),
      );
    });
  });

  describe('closeOpenPaymentsForOrder', () => {
    it('tagihan belum dibayar → EXPIRED, PAID tidak disentuh, bukti yang sedang diperiksa dihitung', async () => {
      const repo = {
        find: jest.fn().mockResolvedValue([
          { id: '1', status: OrderPaymentStatus.PAID },
          { id: '2', status: OrderPaymentStatus.WAITING_PAYMENT },
          { id: '3', status: OrderPaymentStatus.REJECTED },
        ]),
        update: jest.fn().mockResolvedValue({ affected: 2 }),
        count: jest.fn().mockResolvedValue(0),
      };
      const txManager = { getRepository: jest.fn(() => repo) };

      const result = await service.closeOpenPaymentsForOrder(
        '50',
        '4',
        txManager as never,
      );

      const [criteria, values] = repo.update.mock.calls[0] as [
        { id: { value: string[] } },
        { status: OrderPaymentStatus },
      ];
      expect(criteria.id.value).toEqual(['2', '3']);
      expect(values.status).toBe(OrderPaymentStatus.EXPIRED);
      expect(result).toEqual({ waitingVerificationCount: 0 });
    });
  });
});
