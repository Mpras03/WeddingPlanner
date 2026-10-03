import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { VendorProfileService } from './vendor-profile.service';
import { VendorProfile } from './entities/vendor-profile.entity';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../user-roles/entities/user-role.entity';
import { ContactsService } from '../contacts/contacts.service';
import { BankAccountsService } from '../bank-accounts/bank-accounts.service';
import { VerificationDocumentsService } from '../verification-documents/verification-documents.service';
import { AttachmentService } from '../attachment/attachment.service';
import { NotificationsService } from '../../public/notifications/notifications.service';
import { VendorProduct } from '../vendor-products/entities/vendor-product.entity';
import { VendorProductReview } from '../../public/vendor-product-reviews/entities/vendor-product-review.entity';
import { Order } from '../../public/orders/entities/order.entity';
import { CallerContextService } from '../../../common/auth/caller-context.service';

const OWNER_USER_ID = 3;

function makeProfile(overrides: Partial<VendorProfile> = {}): VendorProfile {
  return {
    id: 1,
    user: { id: OWNER_USER_ID },
    businessName: 'Wika Photography',
    status: 3,
    active: true,
    isVerified: true,
    categories: 'Photography,MC',
    createdAt: new Date('2026-06-01'),
    ...overrides,
  } as unknown as VendorProfile;
}

const portfolioFile = {
  originalname: 'p.jpg',
  mimetype: 'image/jpeg',
  buffer: Buffer.from('x'),
  size: 1,
} as Express.Multer.File;

describe('VendorProfileService', () => {
  let service: VendorProfileService;

  const vendorProfileRepository = { findOne: jest.fn(), save: jest.fn() };
  const txVendorProfileRepository = { findOne: jest.fn(), save: jest.fn() };
  const manager = { getRepository: jest.fn(() => txVendorProfileRepository) };
  const dataSource = {
    transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)),
  };
  const contactsService = {
    replaceForUser: jest.fn(),
    findAllByUser: jest.fn(),
  };
  const bankAccountsService = {
    upsertPrimaryForUser: jest.fn(),
    findAllByUser: jest.fn(),
  };
  const verificationDocumentsService = {
    createManyForUser: jest.fn(),
    findAllByUser: jest.fn(),
  };
  const attachmentService = {
    findAll: jest.fn(),
    remove: jest.fn(),
    create: jest.fn(),
  };
  const notificationsService = { notify: jest.fn() };
  const vendorProductRepository = { count: jest.fn() };
  const reviewRepository = { find: jest.fn() };
  const orderRepository = { count: jest.fn() };
  const callerContextService = { resolve: jest.fn(), assertAdmin: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    dataSource.transaction.mockImplementation(
      (cb: (m: typeof manager) => unknown) => cb(manager),
    );
    manager.getRepository.mockReturnValue(txVendorProfileRepository);
    vendorProfileRepository.findOne.mockResolvedValue(makeProfile());
    txVendorProfileRepository.findOne.mockResolvedValue(makeProfile());
    txVendorProfileRepository.save.mockImplementation(
      (value: unknown) => value,
    );
    verificationDocumentsService.createManyForUser.mockResolvedValue([]);
    contactsService.findAllByUser.mockResolvedValue({
      data: [{ id: '1', value: '0812' }],
    });
    bankAccountsService.findAllByUser.mockResolvedValue({
      data: [{ id: '5', accountNumber: '123' }],
    });
    verificationDocumentsService.findAllByUser.mockResolvedValue({ data: [] });
    attachmentService.findAll.mockResolvedValue({ data: [] });
    callerContextService.resolve.mockResolvedValue({ isAdmin: false });

    const moduleRef = await Test.createTestingModule({
      providers: [
        VendorProfileService,
        {
          provide: getRepositoryToken(VendorProfile),
          useValue: vendorProfileRepository,
        },
        { provide: getRepositoryToken(User), useValue: { findOne: jest.fn() } },
        {
          provide: getRepositoryToken(UserRole),
          useValue: { find: jest.fn() },
        },
        { provide: getDataSourceToken(), useValue: dataSource },
        { provide: ContactsService, useValue: contactsService },
        { provide: BankAccountsService, useValue: bankAccountsService },
        {
          provide: VerificationDocumentsService,
          useValue: verificationDocumentsService,
        },
        { provide: AttachmentService, useValue: attachmentService },
        { provide: NotificationsService, useValue: notificationsService },
        {
          provide: getRepositoryToken(VendorProduct),
          useValue: vendorProductRepository,
        },
        {
          provide: getRepositoryToken(VendorProductReview),
          useValue: reviewRepository,
        },
        { provide: getRepositoryToken(Order), useValue: orderRepository },
        { provide: CallerContextService, useValue: callerContextService },
      ],
    }).compile();
    service = moduleRef.get(VendorProfileService);
  });

  describe('update — portofolio tanpa menghapus kontak', () => {
    it('field contacts tidak dikirim → kontak TIDAK diganti', async () => {
      await service.update(
        1,
        {},
        { portfolioImages: [portfolioFile] },
        String(OWNER_USER_ID),
      );
      expect(contactsService.replaceForUser).not.toHaveBeenCalled();
    });

    it('contacts: [] eksplisit → kontak dikosongkan', async () => {
      await service.update(1, { contacts: [] }, {}, String(OWNER_USER_ID));
      expect(contactsService.replaceForUser).toHaveBeenCalledWith(
        OWNER_USER_ID,
        [],
        manager,
      );
    });

    it('keepPortfolioAttachmentIds: hanya foto yang tidak dipertahankan yang dihapus, foto baru ditambahkan setelahnya', async () => {
      attachmentService.findAll.mockResolvedValueOnce({
        data: [{ id: '10' }, { id: '11' }, { id: '12' }],
      });

      await service.update(
        1,
        { keepPortfolioAttachmentIds: ['10', '12'] },
        { portfolioImages: [portfolioFile] },
        String(OWNER_USER_ID),
      );

      expect(attachmentService.remove).toHaveBeenCalledTimes(1);
      expect(attachmentService.remove).toHaveBeenCalledWith('11');
      expect(attachmentService.create).toHaveBeenCalledWith(
        portfolioFile,
        expect.objectContaining({ category: 'portfolio', sortOrder: 2 }),
        String(OWNER_USER_ID),
      );
    });

    it('tanpa keepPortfolioAttachmentIds + upload baru → semua foto lama diganti (perilaku lama)', async () => {
      attachmentService.findAll.mockResolvedValueOnce({
        data: [{ id: '10' }, { id: '11' }],
      });
      await service.update(
        1,
        {},
        { portfolioImages: [portfolioFile] },
        String(OWNER_USER_ID),
      );
      expect(attachmentService.remove).toHaveBeenCalledTimes(2);
    });

    it('user lain (bukan pemilik/admin) → 403', async () => {
      await expect(service.update(1, {}, {}, '99')).rejects.toMatchObject({
        response: { statusCode: 403 },
      });
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });
  });

  describe('akses data sensitif', () => {
    it('GET by id oleh user lain → 403; pemilik & admin boleh', async () => {
      await expect(service.findOne(1, 99)).rejects.toMatchObject({
        response: { statusCode: 403 },
      });

      await expect(service.findOne(1, OWNER_USER_ID)).resolves.toHaveProperty(
        'bankAccounts',
      );

      callerContextService.resolve.mockResolvedValue({ isAdmin: true });
      await expect(service.findOne(1, 1)).resolves.toHaveProperty(
        'bankAccounts',
      );
    });

    it('verify/reject vendor hanya admin', async () => {
      callerContextService.assertAdmin.mockRejectedValue(
        new Error('ADMIN_ONLY'),
      );
      await expect(service.verify(1, String(OWNER_USER_ID))).rejects.toThrow(
        'ADMIN_ONLY',
      );
      await expect(
        service.reject(1, { rejectReason: 'x' }, '4'),
      ).rejects.toThrow('ADMIN_ONLY');
    });
  });

  describe('getStore (profil toko publik)', () => {
    it('vendor belum VERIFIED / nonaktif → 404 STORE_UNAVAILABLE', async () => {
      vendorProfileRepository.findOne.mockResolvedValue(
        makeProfile({ status: 2 }),
      );
      await expect(service.getStore(1)).rejects.toMatchObject({
        response: { statusCode: 404, code: 'STORE_UNAVAILABLE' },
      });

      vendorProfileRepository.findOne.mockResolvedValue(
        makeProfile({ active: false }),
      );
      await expect(service.getStore(1)).rejects.toMatchObject({
        response: { statusCode: 404 },
      });
    });

    it('vendor VERIFIED → data publik + statistik, tanpa rekening/kontak/dokumen/user', async () => {
      attachmentService.findAll
        .mockResolvedValueOnce({ data: [{ id: '32' }, { id: '33' }] })
        .mockResolvedValueOnce({ data: [{ id: '31' }] });
      vendorProductRepository.count.mockResolvedValue(4);
      reviewRepository.find.mockResolvedValue([
        { rating: 5 },
        { rating: 4 },
        { rating: 5 },
      ]);
      orderRepository.count.mockResolvedValue(7);

      const store = await service.getStore(1);

      expect(store).toMatchObject({
        id: 1,
        businessName: 'Wika Photography',
        categories: ['Photography', 'MC'],
        portfolioAttachmentIds: ['32', '33'],
        logoAttachmentId: '31',
        stats: {
          productCount: 4,
          averageRating: 4.67,
          reviewCount: 3,
          soldCount: 7,
        },
        ratingBreakdown: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 2 },
      });
      for (const sensitive of [
        'bankAccounts',
        'contacts',
        'verificationDocuments',
        'user',
        'businessEmail',
        'businessPhone',
      ]) {
        expect(store).not.toHaveProperty(sensitive);
      }
    });
  });
});
