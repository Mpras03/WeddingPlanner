import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  FakeJwtGuard,
  InMemoryRepository,
  applyAppDefaults,
  as,
  setupTestEnv,
} from './helpers';
import { JwtAuthGuard } from '../../src/modules/master/auth/guards/jwt-auth.guard';
import { CallerContextService } from '../../src/common/auth/caller-context.service';
import { VendorProfileController } from '../../src/modules/master/vendor-profile/vendor-profile.controller';
import { VendorProfileService } from '../../src/modules/master/vendor-profile/vendor-profile.service';
import { VendorProfile } from '../../src/modules/master/vendor-profile/entities/vendor-profile.entity';
import { User } from '../../src/modules/master/users/entities/user.entity';
import { UserRole } from '../../src/modules/master/user-roles/entities/user-role.entity';
import { ContactsService } from '../../src/modules/master/contacts/contacts.service';
import { BankAccountsService } from '../../src/modules/master/bank-accounts/bank-accounts.service';
import { VerificationDocumentsService } from '../../src/modules/master/verification-documents/verification-documents.service';
import { AttachmentService } from '../../src/modules/master/attachment/attachment.service';
import { NotificationsService } from '../../src/modules/public/notifications/notifications.service';
import { VendorProduct } from '../../src/modules/master/vendor-products/entities/vendor-product.entity';
import { VendorProductReview } from '../../src/modules/public/vendor-product-reviews/entities/vendor-product-review.entity';
import { Order } from '../../src/modules/public/orders/entities/order.entity';
import { CustomerProfile } from '../../src/modules/master/customer-profile/entities/customer-profile.entity';
import { VendorProductReviewsController } from '../../src/modules/public/vendor-product-reviews/vendor-product-reviews.controller';
import { VendorProductReviewsService } from '../../src/modules/public/vendor-product-reviews/vendor-product-reviews.service';
import { VendorProductsController } from '../../src/modules/master/vendor-products/vendor-products.controller';
import { VendorProductsService } from '../../src/modules/master/vendor-products/vendor-products.service';
import { UsersController } from '../../src/modules/master/users/users.controller';
import { UsersService } from '../../src/modules/master/users/users.service';
import { CryptographyService } from '../../src/modules/master/cryptography/cryptography.service';
import { AttachmentController } from '../../src/modules/master/attachment/attachment.controller';
import { AttachmentAccessService } from '../../src/modules/master/attachment/attachment-access.service';
import { PasswordService } from '../../src/modules/master/cryptography/password.service';
import { ConfigService } from '@nestjs/config';
import { appForbidden } from '../../src/common/errors/app-error';

setupTestEnv();

// Konteks caller per user id: 1 admin, 3 vendor (profil 1), 4 customer.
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
};

const callerContextService = {
  resolve: jest.fn((userId: number) =>
    Promise.resolve({ userId, ...CALLERS[userId] }),
  ),
  assertAdmin: jest.fn(),
  assertSelfOrAdmin: jest.fn(async (targetId: number, userId: number) => {
    const caller = { userId, ...CALLERS[userId] };
    if (!caller.isAdmin && Number(targetId) !== Number(userId)) {
      throw appForbidden();
    }
    return caller;
  }),
};

async function buildApp(
  metadata: Parameters<typeof Test.createTestingModule>[0],
): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule(metadata)
    .overrideGuard(JwtAuthGuard)
    .useClass(FakeJwtGuard)
    .compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  applyAppDefaults(app);
  await app.init();
  return app;
}

// ============================ H1 — vendor self-verify ============================
describe('H1 — vendor-profile tidak bisa memverifikasi diri sendiri', () => {
  let app: INestApplication<App>;

  const savedProfiles: any[] = [];
  const vendorProfileRepository = {
    findOne: jest.fn(),
    create: jest.fn((value: any) => ({ ...value })),
    save: jest.fn((value: any) => {
      savedProfiles.push({ ...value });
      return Promise.resolve({ id: 99, ...value });
    }),
  };
  const txVendorProfileRepository = {
    findOne: jest.fn(),
    save: jest.fn((value: any) => Promise.resolve(value)),
  };
  const manager = { getRepository: jest.fn(() => txVendorProfileRepository) };
  const dataSource = {
    transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)),
  };
  const bankAccountsService = {
    upsertPrimaryForUser: jest.fn(),
    findAllByUser: jest.fn(),
  };
  const notificationsService = { notify: jest.fn() };
  const userRoleRepository = { find: jest.fn() };

  const ownProfile = (overrides: Record<string, unknown> = {}) => ({
    id: 1,
    user: { id: 3 },
    businessName: 'Wika',
    status: 3,
    isVerified: true,
    active: true,
    ...overrides,
  });

  beforeAll(async () => {
    app = await buildApp({
      controllers: [VendorProfileController],
      providers: [
        VendorProfileService,
        { provide: CallerContextService, useValue: callerContextService },
        {
          provide: getRepositoryToken(VendorProfile),
          useValue: vendorProfileRepository,
        },
        {
          provide: getRepositoryToken(User),
          useValue: {
            findOne: jest.fn((opts: any) =>
              Promise.resolve({ id: opts.where.id }),
            ),
          },
        },
        { provide: getRepositoryToken(UserRole), useValue: userRoleRepository },
        { provide: getDataSourceToken(), useValue: dataSource },
        {
          provide: ContactsService,
          useValue: {
            replaceForUser: jest.fn(),
            findAllByUser: jest.fn().mockResolvedValue({ data: [] }),
          },
        },
        { provide: BankAccountsService, useValue: bankAccountsService },
        {
          provide: VerificationDocumentsService,
          useValue: {
            createManyForUser: jest.fn().mockResolvedValue([]),
            findAllByUser: jest.fn().mockResolvedValue({ data: [] }),
          },
        },
        {
          provide: AttachmentService,
          useValue: {
            findAll: jest.fn().mockResolvedValue({ data: [] }),
            create: jest.fn(),
            remove: jest.fn(),
          },
        },
        { provide: NotificationsService, useValue: notificationsService },
        {
          provide: getRepositoryToken(VendorProduct),
          useValue: { count: jest.fn() },
        },
        {
          provide: getRepositoryToken(VendorProductReview),
          useValue: { find: jest.fn() },
        },
        { provide: getRepositoryToken(Order), useValue: { count: jest.fn() } },
      ],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    savedProfiles.length = 0;
    vendorProfileRepository.findOne.mockImplementation((opts: any) =>
      // create(): belum punya profil; update()/aggregate: profil milik user 3
      Promise.resolve(
        opts?.where?.user && opts.where.user.id === 4 ? null : ownProfile(),
      ),
    );
    txVendorProfileRepository.findOne.mockImplementation(() =>
      Promise.resolve(ownProfile()),
    );
    dataSource.transaction.mockImplementation(
      (cb: (m: typeof manager) => unknown) => cb(manager),
    );
    userRoleRepository.find.mockResolvedValue([{ user: { id: 1 } }]);
    bankAccountsService.findAllByUser.mockResolvedValue({
      data: [
        { bankName: 'BCA', accountNumber: '111', accountHolderName: 'Wika' },
      ],
    });
  });

  it('customer yang mengirim status=3 & isVerified=true saat membuat profil tetap tersimpan sebagai DRAFT tidak terverifikasi', async () => {
    await request(app.getHttpServer())
      .post('/vendor-profile')
      .set(as(4))
      .send({
        userId: 4,
        businessName: 'Palsu',
        status: 3,
        isVerified: true,
        active: true,
      })
      .expect(201);

    expect(savedProfiles).toHaveLength(1);
    expect(savedProfiles[0].status).toBe(1);
    expect(savedProfiles[0].isVerified).toBe(false);
  });

  it('admin tetap boleh menentukan status saat membuat profil', async () => {
    await request(app.getHttpServer())
      .post('/vendor-profile')
      .set(as(1))
      .send({
        userId: 4,
        businessName: 'Dibuat admin',
        status: 3,
        isVerified: true,
      })
      .expect(201);

    expect(savedProfiles[0].status).toBe(3);
    expect(savedProfiles[0].isVerified).toBe(true);
  });

  it('vendor non-admin tidak bisa mengaktifkan kembali akunnya sendiri lewat active=true', async () => {
    txVendorProfileRepository.findOne.mockImplementation(() =>
      Promise.resolve(ownProfile({ active: false, status: 5 })),
    );

    await request(app.getHttpServer())
      .put('/vendor-profile/1')
      .set(as(3))
      .send({ active: true, description: 'baru' })
      .expect(200);

    const saved = txVendorProfileRepository.save.mock.calls[0][0];
    expect(saved.active).toBe(false);
    expect(saved.description).toBe('baru');
  });

  it('vendor VERIFIED yang mengganti rekening kembali ke PENDING_VERIFICATION dan admin diberi tahu', async () => {
    await request(app.getHttpServer())
      .put('/vendor-profile/1')
      .set(as(3))
      .send({
        bankAccount: {
          bankName: 'BCA',
          accountNumber: '999',
          accountHolderName: 'Penipu',
        },
      })
      .expect(200);

    const saved = txVendorProfileRepository.save.mock.calls[0][0];
    expect(saved.status).toBe(2);
    expect(saved.isVerified).toBe(false);
    expect(notificationsService.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 1,
        type: 'VENDOR_VERIFICATION_SUBMITTED',
      }),
    );
  });

  it('vendor VERIFIED yang hanya mengubah deskripsi tetap VERIFIED', async () => {
    await request(app.getHttpServer())
      .put('/vendor-profile/1')
      .set(as(3))
      .send({ description: 'deskripsi baru' })
      .expect(200);

    const saved = txVendorProfileRepository.save.mock.calls[0][0];
    expect(saved.status).toBe(3);
    expect(saved.isVerified).toBe(true);
    expect(notificationsService.notify).not.toHaveBeenCalled();
  });
});

// ============================ H3 — ubah password/email lewat PUT /users/:id ============================
describe('H3 — PUT /users/:id tidak boleh mengganti password/email tanpa verifikasi', () => {
  let app: INestApplication<App>;
  let users: InMemoryRepository<any>;
  let crypto: CryptographyService;

  beforeEach(async () => {
    users = new InMemoryRepository<any>([
      {
        id: 4,
        fullname: 'Jane',
        email: 'jane@example.com',
        passwordHash: 'x',
        active: true,
      },
      {
        id: 5,
        fullname: 'Lain',
        email: 'lain@example.com',
        passwordHash: 'y',
        active: true,
      },
    ]);
    app = await buildApp({
      controllers: [UsersController],
      providers: [
        UsersService,
        CryptographyService,
        PasswordService,
        { provide: ConfigService, useValue: new ConfigService({}) },
        { provide: CallerContextService, useValue: callerContextService },
        { provide: getRepositoryToken(User), useValue: users },
      ],
    });
    crypto = app.get(CryptographyService);
  });

  afterEach(async () => {
    await app.close();
  });

  it('non-admin tidak boleh mengganti password sendiri lewat PUT /users/:id', async () => {
    await request(app.getHttpServer())
      .put('/users/4')
      .set(as(4))
      .send({ password: 'Curian123!' })
      .expect(403);
    expect(users.rows[0].passwordHash).toBe('x');
    expect(crypto).toBeDefined();
  });

  it('non-admin tidak boleh mengganti email sendiri lewat PUT /users/:id', async () => {
    await request(app.getHttpServer())
      .put('/users/4')
      .set(as(4))
      .send({ email: 'penyerang@example.com' })
      .expect(403);
    expect(users.rows[0].email).toBe('jane@example.com');
  });

  it('non-admin tetap boleh mengubah nama sendiri', async () => {
    await request(app.getHttpServer())
      .put('/users/4')
      .set(as(4))
      .send({ fullname: 'Jane Baru' })
      .expect(200);
  });

  it('admin boleh mengganti password user (kebijakan password berlaku)', async () => {
    await request(app.getHttpServer())
      .put('/users/4')
      .set(as(1))
      .send({ password: 'lemahsaja' })
      .expect(400);
    await request(app.getHttpServer())
      .put('/users/4')
      .set(as(1))
      .send({ password: 'KuatSekali1!' })
      .expect(200);
  });
});

// ============================ H4 — kebocoran data di endpoint publik ============================
describe('H4 — respons publik tidak membocorkan data pribadi', () => {
  let app: INestApplication<App>;

  const customer = {
    id: 2,
    fullName: 'Siti Aminah',
    birthDate: '1995-02-03',
    address: 'Jl. Rahasia 1',
    weddingLocation: 'Gedung Rahasia',
    estimatedBudget: 987654321,
    user: { id: 4, email: 'siti-privat@example.com', passwordHash: 'x' },
  };
  const vendor = {
    id: 1,
    businessName: 'Wika Photography',
    description: 'Fotografer',
    city: 'Jakarta',
    province: 'DKI',
    serviceArea: 'Jabodetabek',
    categories: 'Photography,MC',
    isVerified: true,
    logoUrl: 'https://cdn.example.com/logo.png',
    businessEmail: 'vendor-privat@example.com',
    businessPhone: '0811-privat',
    businessAddress: 'Jl. Vendor Rahasia',
    latitude: -6.123,
    longitude: 106.456,
    rejectReason: 'alasan-privat',
    user: { id: 3, email: 'owner-privat@example.com' },
  };
  const order = {
    id: '50',
    orderNumber: 'PYW-1',
    notes: 'catatan-privat',
    eventLocation: 'lokasi-privat',
    totalAmount: 5000,
    customer,
    vendor,
  };

  beforeAll(async () => {
    const reviewRow = {
      id: '9',
      rating: 5,
      comment: 'Bagus',
      active: true,
      order,
      customer,
      vendor,
      vendorProduct: { id: '7', name: 'Paket A', price: 1000, vendor },
    };
    const productRow = {
      id: '7',
      name: 'Paket A',
      status: 'ACTIVE',
      active: true,
      price: 1000,
      vendor,
    };

    app = await buildApp({
      controllers: [VendorProductReviewsController, VendorProductsController],
      providers: [
        VendorProductReviewsService,
        VendorProductsService,
        { provide: CallerContextService, useValue: callerContextService },
        {
          provide: getRepositoryToken(VendorProductReview),
          useValue: {
            findAndCount: jest.fn().mockResolvedValue([[reviewRow], 1]),
            find: jest.fn().mockResolvedValue([reviewRow]),
            findOne: jest.fn().mockResolvedValue(reviewRow),
          },
        },
        {
          provide: getRepositoryToken(Order),
          useValue: { count: jest.fn().mockResolvedValue(0) },
        },
        { provide: getRepositoryToken(CustomerProfile), useValue: {} },
        {
          provide: getRepositoryToken(VendorProduct),
          useValue: { findOne: jest.fn().mockResolvedValue(productRow) },
        },
        { provide: getRepositoryToken(VendorProfile), useValue: {} },
        {
          provide: AttachmentService,
          useValue: { findAll: jest.fn().mockResolvedValue({ data: [] }) },
        },
      ],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const SENSITIVE = [
    'birthDate',
    'Jl. Rahasia 1',
    'Gedung Rahasia',
    '987654321',
    'siti-privat@example.com',
    'passwordHash',
    'catatan-privat',
    'lokasi-privat',
    'vendor-privat@example.com',
    '0811-privat',
    'Jl. Vendor Rahasia',
    '106.456',
    'alasan-privat',
    'owner-privat@example.com',
  ];

  it('GET /vendor-product-reviews hanya berisi field publik customer/order/vendorProduct', async () => {
    const response = await request(app.getHttpServer())
      .get('/vendor-product-reviews')
      .set(as(4))
      .expect(200);

    const text = JSON.stringify(response.body);
    for (const secret of SENSITIVE) {
      expect(text).not.toContain(secret);
    }

    // field yang dibaca frontend tetap ada
    const review = response.body.data.data[0];
    expect(review.customer.fullName).toBe('Siti Aminah');
    expect(review.order.orderNumber).toBe('PYW-1');
    expect(review.order.id).toBe('50');
    expect(review.vendorProduct.name).toBe('Paket A');
    expect(review.vendorProduct.id).toBe('7');
  });

  it('GET /vendor-product-reviews/:id juga tidak membocorkan data pribadi', async () => {
    const response = await request(app.getHttpServer())
      .get('/vendor-product-reviews/9')
      .set(as(4))
      .expect(200);

    const text = JSON.stringify(response.body);
    for (const secret of SENSITIVE) {
      expect(text).not.toContain(secret);
    }
    expect(response.body.data.customer.fullName).toBe('Siti Aminah');
  });

  it('GET /vendor-products/:id hanya memuat field publik vendor, status produk tetap ada', async () => {
    const response = await request(app.getHttpServer())
      .get('/vendor-products/7')
      .set(as(4))
      .expect(200);

    const text = JSON.stringify(response.body);
    for (const secret of SENSITIVE) {
      expect(text).not.toContain(secret);
    }
    expect(response.body.data.vendor.id).toBe(1);
    expect(response.body.data.vendor.businessName).toBe('Wika Photography');
    expect(response.body.data.status).toBe('ACTIVE');
    expect(response.body.data.active).toBe(true);
  });
});

// ============================ M2 — batas upload di level multer ============================
describe('M2 — upload dibatasi multer sebelum masuk ke handler', () => {
  let app: INestApplication<App>;
  const attachmentService = { create: jest.fn() };

  beforeAll(async () => {
    app = await buildApp({
      controllers: [AttachmentController],
      providers: [
        { provide: AttachmentService, useValue: attachmentService },
        {
          provide: AttachmentAccessService,
          useValue: { assertCanWrite: jest.fn() },
        },
      ],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('file lebih dari 5 MB ditolak 413 oleh multer (handler tidak dijalankan)', async () => {
    const big = Buffer.alloc(6 * 1024 * 1024, 0x61);
    const response = await request(app.getHttpServer())
      .post('/attachments')
      .set(as(4))
      .field('referenceTable', 'customer_profiles')
      .field('referenceId', '2')
      .attach('file', big, { filename: 'besar.png', contentType: 'image/png' });

    expect(response.status).toBe(413);
    expect(attachmentService.create).not.toHaveBeenCalled();
  });
});
