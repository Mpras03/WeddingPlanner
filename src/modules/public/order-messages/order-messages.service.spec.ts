import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { OrderMessagesService } from './order-messages.service';
import { OrderMessage } from './entities/order-message.entity';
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
const STRANGER = {
  userId: 9,
  isAdmin: false,
  customerProfileId: 99,
  vendorProfileId: null,
};
const ADMIN = {
  userId: 1,
  isAdmin: true,
  customerProfileId: null,
  vendorProfileId: null,
};

function makeOrder(status: OrderStatus = OrderStatus.CONFIRMED): Order {
  return {
    id: '50',
    orderNumber: 'PYW-261003-AAAA',
    status,
    customer: { id: 2, user: { id: 4 } },
    vendor: { id: 1, user: { id: 3 } },
  } as unknown as Order;
}

const image = {
  mimetype: 'image/png',
  originalname: 'a.png',
  buffer: Buffer.from('x'),
  size: 1,
} as Express.Multer.File;
const pdf = {
  mimetype: 'application/pdf',
  originalname: 'a.pdf',
  buffer: Buffer.from('x'),
  size: 1,
} as Express.Multer.File;

describe('OrderMessagesService', () => {
  let service: OrderMessagesService;

  const orderMessageRepository = {
    find: jest.fn(),
    count: jest.fn(),
    save: jest.fn(),
    create: jest.fn((value: unknown) => value),
    findOne: jest.fn(),
    update: jest.fn(),
  };
  const orderRepository = { findOne: jest.fn() };
  const attachmentService = { create: jest.fn(), findAll: jest.fn() };
  const notificationsService = { notify: jest.fn() };
  const callerContextService = { resolve: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    orderMessageRepository.create.mockImplementation((value: unknown) => value);
    orderMessageRepository.save.mockImplementation((value: object) => ({
      ...value,
      id: '15',
    }));
    orderMessageRepository.findOne.mockResolvedValue(null);
    attachmentService.findAll.mockResolvedValue({ data: [] });
    orderRepository.findOne.mockResolvedValue(makeOrder());

    const moduleRef = await Test.createTestingModule({
      providers: [
        OrderMessagesService,
        {
          provide: getRepositoryToken(OrderMessage),
          useValue: orderMessageRepository,
        },
        { provide: getRepositoryToken(Order), useValue: orderRepository },
        { provide: AttachmentService, useValue: attachmentService },
        { provide: NotificationsService, useValue: notificationsService },
        { provide: CallerContextService, useValue: callerContextService },
      ],
    }).compile();
    service = moduleRef.get(OrderMessagesService);
  });

  it('customer pemilik bisa kirim teks + gambar; vendor dapat notifikasi ber-actionUrl', async () => {
    callerContextService.resolve.mockResolvedValue(CUSTOMER);

    const result = await service.create(
      '50',
      { message: '  Halo kak  ' },
      [image],
      4,
    );

    expect(orderMessageRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ senderRole: 'CUSTOMER', message: 'Halo kak' }),
    );
    expect(attachmentService.create).toHaveBeenCalledWith(
      image,
      expect.objectContaining({
        referenceTable: 'order_messages',
        category: 'chat_image',
      }),
      '4',
    );
    expect(notificationsService.notify).toHaveBeenCalledTimes(1);
    expect(notificationsService.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 3,
        type: 'ORDER_MESSAGE',
        actionUrl: '/vendor/orders/50',
      }),
    );
    expect(result.isMine).toBe(true);
    expect(result.message).toBe('Halo kak');
  });

  it('vendor penerima bisa kirim; customer yang dinotifikasi', async () => {
    callerContextService.resolve.mockResolvedValue(VENDOR);
    await service.create('50', { message: 'Bisa kak' }, [], 3);
    expect(notificationsService.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 4, actionUrl: '/customer/orders/50' }),
    );
  });

  it('user lain → 403', async () => {
    callerContextService.resolve.mockResolvedValue(STRANGER);
    await expect(
      service.create('50', { message: 'x' }, [], 9),
    ).rejects.toMatchObject({
      response: { statusCode: 403 },
    });
    await expect(service.findAll('50', {}, 9)).rejects.toMatchObject({
      response: { statusCode: 403 },
    });
  });

  it('pesan kosong tanpa gambar → 400; lampiran non-gambar → 400', async () => {
    callerContextService.resolve.mockResolvedValue(CUSTOMER);
    await expect(
      service.create('50', { message: '   ' }, [], 4),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create('50', {}, [pdf], 4)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(orderMessageRepository.save).not.toHaveBeenCalled();
  });

  it('order CANCELLED → 409 ORDER_CLOSED', async () => {
    orderRepository.findOne.mockResolvedValue(makeOrder(OrderStatus.CANCELLED));
    callerContextService.resolve.mockResolvedValue(CUSTOMER);
    await expect(
      service.create('50', { message: 'x' }, [], 4),
    ).rejects.toMatchObject({
      response: { statusCode: 409, code: 'ORDER_CLOSED' },
    });
  });

  it('order REJECTED_BY_VENDOR → customer & vendor sama-sama 409 ORDER_CLOSED, canSend false', async () => {
    orderRepository.findOne.mockResolvedValue(
      makeOrder(OrderStatus.REJECTED_BY_VENDOR),
    );
    for (const [caller, userId] of [
      [CUSTOMER, 4],
      [VENDOR, 3],
    ] as const) {
      callerContextService.resolve.mockResolvedValue(caller);
      await expect(
        service.create('50', { message: 'x' }, [image], userId),
      ).rejects.toMatchObject({
        response: { statusCode: 409, code: 'ORDER_CLOSED' },
      });
    }
    expect(orderMessageRepository.save).not.toHaveBeenCalled();
    expect(attachmentService.create).not.toHaveBeenCalled();

    callerContextService.resolve.mockResolvedValue(CUSTOMER);
    orderMessageRepository.find.mockResolvedValue([]);
    orderMessageRepository.count.mockResolvedValue(0);
    await expect(service.findAll('50', {}, 4)).resolves.toMatchObject({
      canSend: false,
    });
  });

  it('admin boleh membaca, tapi hanya boleh mengirim saat order DISPUTED', async () => {
    callerContextService.resolve.mockResolvedValue(ADMIN);
    orderMessageRepository.find.mockResolvedValue([]);
    orderMessageRepository.count.mockResolvedValue(0);

    await expect(service.findAll('50', {}, 1)).resolves.toMatchObject({
      canSend: false,
    });
    await expect(
      service.create('50', { message: 'x' }, [], 1),
    ).rejects.toMatchObject({
      response: { statusCode: 403 },
    });

    orderRepository.findOne.mockResolvedValue(makeOrder(OrderStatus.DISPUTED));
    await service.create('50', { message: 'Mediasi admin' }, [], 1);
    expect(orderMessageRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ senderRole: 'ADMIN' }),
    );
    expect(notificationsService.notify).toHaveBeenCalledTimes(2);
  });

  it('list: halaman berisi pesan lama → baru, isMine & unreadCount', async () => {
    callerContextService.resolve.mockResolvedValue(CUSTOMER);
    orderMessageRepository.find.mockResolvedValue([
      {
        id: '2',
        message: 'baru',
        sender: { id: 3, fullname: 'Vendor' },
        senderRole: 'VENDOR',
      },
      {
        id: '1',
        message: 'lama',
        sender: { id: 4, fullname: 'Customer' },
        senderRole: 'CUSTOMER',
      },
    ]);
    orderMessageRepository.count
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1);

    const result = await service.findAll('50', {}, 4);

    expect(result.data.map((message) => message.id)).toEqual(['1', '2']);
    expect(result.data[0].isMine).toBe(true);
    expect(result.data[1].isMine).toBe(false);
    expect(result.unreadCount).toBe(1);
    expect(result.canSend).toBe(true);
  });

  it('mark read hanya menandai pesan dari pihak lawan; admin tidak menandai', async () => {
    callerContextService.resolve.mockResolvedValue(VENDOR);
    orderMessageRepository.update.mockResolvedValue({ affected: 2 });

    await expect(service.markAsRead('50', 3)).resolves.toEqual({ updated: 2 });
    const [criteria] = orderMessageRepository.update.mock.calls[0] as [
      Record<string, unknown>,
    ];
    expect(criteria).toMatchObject({ order: { id: '50' }, isRead: false });
    expect(JSON.stringify(criteria.sender)).toContain('3');

    jest.clearAllMocks();
    callerContextService.resolve.mockResolvedValue(ADMIN);
    orderRepository.findOne.mockResolvedValue(makeOrder());
    await expect(service.markAsRead('50', 1)).resolves.toEqual({ updated: 0 });
    expect(orderMessageRepository.update).not.toHaveBeenCalled();
  });
});
