import { Test } from '@nestjs/testing';
import {
  CanActivate,
  ClassSerializerInterceptor,
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { ResponseInterceptor } from '../src/common/response/interceptor/response.interceptor';
import { JwtAuthGuard } from '../src/modules/master/auth/guards/jwt-auth.guard';
import { CallerContextService } from '../src/common/auth/caller-context.service';
import { VendorProductsController } from '../src/modules/master/vendor-products/vendor-products.controller';
import { VendorProductsService } from '../src/modules/master/vendor-products/vendor-products.service';
import { VendorProfileController } from '../src/modules/master/vendor-profile/vendor-profile.controller';
import { VendorProfileService } from '../src/modules/master/vendor-profile/vendor-profile.service';
import { OrderMessagesController } from '../src/modules/public/order-messages/order-messages.controller';
import { OrderMessagesService } from '../src/modules/public/order-messages/order-messages.service';
import { OrderPaymentsController } from '../src/modules/public/order-payments/order-payments.controller';
import { OrderPaymentsService } from '../src/modules/public/order-payments/order-payments.service';
import { OrderPayment } from '../src/modules/public/order-payments/entities/order-payment.entity';
import { OrderPaymentProof } from '../src/modules/public/order-payments/entities/order-payment-proof.entity';
import { AttachmentService } from '../src/modules/master/attachment/attachment.service';
import { NotificationsService } from '../src/modules/public/notifications/notifications.service';
import {
  BudgetController,
  DashboardController,
} from '../src/modules/public/dashboard/dashboard.controller';
import { DashboardService } from '../src/modules/public/dashboard/dashboard.service';
import { BudgetService } from '../src/modules/public/dashboard/budget.service';

// Guard palsu: user diambil dari header x-test-user-id (tanpa header → 401 seperti JwtAuthGuard).
class FakeJwtGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string>; user?: unknown }>();
    const userId = req.headers['x-test-user-id'];
    if (!userId) {
      return false;
    }
    req.user = { userId: Number(userId) };
    return true;
  }
}

// Konteks caller per user id untuk skenario test.
const CALLERS: Record<
  number,
  {
    isAdmin: boolean;
    customerProfileId: number | null;
    vendorProfileId: number | null;
  }
> = {
  1: { isAdmin: true, customerProfileId: null, vendorProfileId: null },
  3: { isAdmin: false, customerProfileId: null, vendorProfileId: 1 },
  4: { isAdmin: false, customerProfileId: 2, vendorProfileId: null },
  9: { isAdmin: false, customerProfileId: null, vendorProfileId: 77 },
};

describe('Feedback FE — routing, validasi & kode error (e2e)', () => {
  let app: INestApplication<App>;

  const vendorProductsService = {
    findAll: jest
      .fn()
      .mockResolvedValue({ data: [], total: 0, pageNumber: 1, pageSize: 10 }),
    getFilterOptions: jest.fn().mockResolvedValue({
      locations: ['Jakarta'],
      priceRange: { min: 1, max: 2 },
      maxCapacity: 100,
      sortOptions: [],
    }),
    checkAvailability: jest.fn().mockResolvedValue({
      available: false,
      reason: 'DATE_FULL',
      message: 'Tanggal sudah penuh',
    }),
  };
  const vendorProfileService = {
    getStore: jest.fn().mockResolvedValue({
      id: 1,
      businessName: 'Wika',
      portfolioAttachmentIds: ['32'],
    }),
  };
  const orderMessagesService = {
    findAll: jest.fn().mockResolvedValue({
      data: [],
      total: 0,
      pageNumber: 1,
      pageSize: 30,
      unreadCount: 0,
      canSend: true,
    }),
    create: jest.fn().mockResolvedValue({
      id: '15',
      message: 'Halo',
      imageAttachmentIds: ['88'],
    }),
    markAsRead: jest.fn().mockResolvedValue({ updated: 1 }),
  };
  const dashboardService = {
    getSummary: jest
      .fn()
      .mockResolvedValue({ role: 'customer', orders: { total: 1 } }),
  };
  const budgetService = {
    getSummaryForCaller: jest
      .fn()
      .mockResolvedValue({ totalBudget: 100, remainingBudget: 40 }),
  };

  // OrderPaymentsService asli (repository di-mock) supaya validasi ownership & format error teruji utuh.
  const paymentRow = {
    id: '7',
    status: 'WAITING_VERIFICATION',
    order: {
      id: '50',
      orderNumber: 'PYW-1',
      customer: { id: 2, user: { id: 4 } },
      vendor: { id: 1, user: { id: 3 } },
    },
  };
  const orderPaymentRepository = {
    findOne: jest.fn().mockResolvedValue(paymentRow),
    findAndCount: jest.fn(),
    find: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [
        VendorProductsController,
        VendorProfileController,
        OrderMessagesController,
        OrderPaymentsController,
        DashboardController,
        BudgetController,
      ],
      providers: [
        { provide: VendorProductsService, useValue: vendorProductsService },
        { provide: VendorProfileService, useValue: vendorProfileService },
        { provide: OrderMessagesService, useValue: orderMessagesService },
        { provide: DashboardService, useValue: dashboardService },
        { provide: BudgetService, useValue: budgetService },
        OrderPaymentsService,
        {
          provide: getRepositoryToken(OrderPayment),
          useValue: orderPaymentRepository,
        },
        {
          provide: getRepositoryToken(OrderPaymentProof),
          useValue: { find: jest.fn().mockResolvedValue([]) },
        },
        { provide: getDataSourceToken(), useValue: { transaction: jest.fn() } },
        {
          provide: AttachmentService,
          useValue: { findAll: jest.fn().mockResolvedValue({ data: [] }) },
        },
        { provide: NotificationsService, useValue: { notify: jest.fn() } },
        {
          provide: CallerContextService,
          useValue: {
            resolve: jest.fn((userId: number) =>
              Promise.resolve({ userId, ...CALLERS[userId] }),
            ),
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useClass(FakeJwtGuard)
      .compile();

    app = moduleRef.createNestApplication();
    // Sama seperti main.ts
    app.useGlobalInterceptors(
      new ClassSerializerInterceptor(app.get(Reflector)),
      new ResponseInterceptor(app.get(Reflector)),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const as = (userId: number) => ({ 'x-test-user-id': String(userId) });

  it('tanpa login → 403 dari guard', async () => {
    await request(app.getHttpServer()).get('/dashboard/summary').expect(403);
  });

  describe('A1 — cek ketersediaan', () => {
    it('eventDate kosong / format salah → 400', async () => {
      await request(app.getHttpServer())
        .get('/vendor-products/10/availability')
        .set(as(4))
        .expect(400);
      await request(app.getHttpServer())
        .get('/vendor-products/10/availability?eventDate=20-12-2026')
        .set(as(4))
        .expect(400);
    });

    it('format benar → 200 dengan envelope { status, message, data }', async () => {
      const res = await request(app.getHttpServer())
        .get('/vendor-products/10/availability?eventDate=2026-12-20')
        .set(as(4))
        .expect(200);
      expect(res.body).toMatchObject({
        status: true,
        message: 'Success Check Vendor Product Availability',
        data: { available: false, reason: 'DATE_FULL' },
      });
      expect(vendorProductsService.checkAvailability).toHaveBeenCalledWith(
        '10',
        '2026-12-20',
      );
    });
  });

  describe('A5 — filter & sorting marketplace', () => {
    it('query filter tervalidasi & dikonversi ke tipe yang benar', async () => {
      await request(app.getHttpServer())
        .get(
          '/vendor-products?marketplace=true&category=catering&location=Jakarta&minPrice=1000&maxPrice=5000&minCapacity=100&sortBy=price_asc',
        )
        .set(as(4))
        .expect(200);
      expect(vendorProductsService.findAll).toHaveBeenLastCalledWith(
        expect.objectContaining({
          marketplace: true,
          category: 'catering',
          location: 'Jakarta',
          minPrice: 1000,
          maxPrice: 5000,
          minCapacity: 100,
          sortBy: 'price_asc',
        }),
      );
    });

    it('sortBy tidak dikenal / minPrice negatif → 400', async () => {
      await request(app.getHttpServer())
        .get('/vendor-products?sortBy=xxx')
        .set(as(4))
        .expect(400);
      await request(app.getHttpServer())
        .get('/vendor-products?minPrice=-1')
        .set(as(4))
        .expect(400);
    });

    it('filter-options tidak tertangkap route :id', async () => {
      const res = await request(app.getHttpServer())
        .get('/vendor-products/filter-options')
        .set(as(4))
        .expect(200);
      expect(res.body.data.locations).toEqual(['Jakarta']);
    });
  });

  describe('A4 — percakapan pesanan', () => {
    it('kirim pesan multipart teks + gambar → 201', async () => {
      const res = await request(app.getHttpServer())
        .post('/orders/50/messages')
        .set(as(4))
        .field('message', 'Halo')
        .attach('images', Buffer.from('fake-image'), {
          filename: 'a.png',
          contentType: 'image/png',
        })
        .expect(201);
      expect(res.body.data.imageAttachmentIds).toEqual(['88']);
      const [orderId, dto, files, userId] = orderMessagesService.create.mock
        .calls[0] as [string, { message: string }, unknown[], number];
      expect(orderId).toBe('50');
      expect(dto.message).toBe('Halo');
      expect(files).toHaveLength(1);
      expect(userId).toBe(4);
    });

    it('field tidak dikenal ditolak (forbidNonWhitelisted) → 400', async () => {
      await request(app.getHttpServer())
        .post('/orders/50/messages')
        .set(as(4))
        .field('message', 'Halo')
        .field('senderRole', 'ADMIN')
        .expect(400);
    });

    it('list & tandai dibaca', async () => {
      await request(app.getHttpServer())
        .get('/orders/50/messages?pageSize=20')
        .set(as(3))
        .expect(200);
      const res = await request(app.getHttpServer())
        .put('/orders/50/messages/read')
        .set(as(3))
        .expect(200);
      expect(res.body.data).toEqual({ updated: 1 });
    });
  });

  describe('B4/B5 — verifikasi pembayaran (service asli)', () => {
    it('vendor lain → 403 dengan code FORBIDDEN_RESOURCE', async () => {
      const res = await request(app.getHttpServer())
        .put('/order-payments/7/verify')
        .set(as(9))
        .expect(403);
      expect(res.body).toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN_RESOURCE',
      });
    });

    it('customer → 403', async () => {
      await request(app.getHttpServer())
        .put('/order-payments/7/verify')
        .set(as(4))
        .expect(403);
    });

    it('histori bukti hanya untuk pemilik/admin', async () => {
      await request(app.getHttpServer())
        .get('/order-payments/7/proofs')
        .set(as(9))
        .expect(403);
      const res = await request(app.getHttpServer())
        .get('/order-payments/7/proofs')
        .set(as(4))
        .expect(200);
      expect(res.body.data).toEqual([]);
    });
  });

  describe('A2/A3 — dashboard & budget', () => {
    it('dashboard summary meneruskan role & user', async () => {
      await request(app.getHttpServer())
        .get('/dashboard/summary?role=customer')
        .set(as(4))
        .expect(200);
      expect(dashboardService.getSummary).toHaveBeenLastCalledWith(
        'customer',
        4,
      );
      await request(app.getHttpServer())
        .get('/dashboard/summary?role=superadmin')
        .set(as(4))
        .expect(400);
    });

    it('budget summary → 200', async () => {
      const res = await request(app.getHttpServer())
        .get('/budget/summary')
        .set(as(4))
        .expect(200);
      expect(res.body.data).toEqual({ totalBudget: 100, remainingBudget: 40 });
    });
  });

  describe('B2 — profil toko publik', () => {
    it('GET /vendor-profile/:id/store → 200', async () => {
      const res = await request(app.getHttpServer())
        .get('/vendor-profile/1/store')
        .set(as(4))
        .expect(200);
      expect(res.body.data).toMatchObject({
        id: 1,
        portfolioAttachmentIds: ['32'],
      });
    });

    it('id bukan angka → 400', async () => {
      await request(app.getHttpServer())
        .get('/vendor-profile/abc/store')
        .set(as(4))
        .expect(400);
    });
  });
});
