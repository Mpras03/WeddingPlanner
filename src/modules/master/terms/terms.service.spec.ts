import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { TermsService } from './terms.service';
import { TermsVersion } from './entities/terms-version.entity';
import { UserTermsAcceptance } from './entities/user-terms-acceptance.entity';
import { TermsType } from './terms-type.enum';
import { hashTermsContent } from './terms-hash';
import { CallerContextService } from '../../../common/auth/caller-context.service';

const meta = { ipAddress: '10.0.0.1', userAgent: 'jest' };

const activeCustomer = {
  id: 2,
  termsType: TermsType.CUSTOMER,
  version: '1.1',
  isActive: true,
} as TermsVersion;

describe('TermsService', () => {
  let service: TermsService;

  const termsVersionRepository = { findOne: jest.fn(), find: jest.fn() };
  const acceptanceRepository = {
    exists: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const callerContextService = { resolve: jest.fn() };

  // Repository di dalam transaksi (manager.getRepository)
  const txTermsRepository = {
    findOne: jest.fn(),
    create: jest.fn((value) => value),
    save: jest.fn((value) => Promise.resolve({ id: 99, ...value })),
    update: jest.fn(),
  };
  const txAcceptanceRepository = {
    findOne: jest.fn(),
    create: jest.fn((value) => value),
    save: jest.fn((value) => Promise.resolve({ id: 7, ...value })),
  };
  const manager = {
    getRepository: jest.fn((entity) =>
      entity === TermsVersion ? txTermsRepository : txAcceptanceRepository,
    ),
  };
  const dataSource = { transaction: jest.fn((work) => work(manager)) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TermsService,
        { provide: getDataSourceToken(), useValue: dataSource },
        {
          provide: getRepositoryToken(TermsVersion),
          useValue: termsVersionRepository,
        },
        {
          provide: getRepositoryToken(UserTermsAcceptance),
          useValue: acceptanceRepository,
        },
        { provide: CallerContextService, useValue: callerContextService },
      ],
    }).compile();
    service = moduleRef.get(TermsService);
  });

  describe('findActive', () => {
    it('jenis dari URL tidak case-sensitive', async () => {
      termsVersionRepository.findOne.mockResolvedValue(activeCustomer);
      await expect(service.findActive('customer')).resolves.toBe(
        activeCustomer,
      );
      expect(termsVersionRepository.findOne).toHaveBeenCalledWith({
        where: { termsType: TermsType.CUSTOMER, isActive: true },
      });
    });

    it('jenis tidak dikenal → 400 TERMS_INVALID', async () => {
      await expect(service.findActive('admin')).rejects.toMatchObject({
        response: { code: 'TERMS_INVALID' },
      });
    });

    it('belum ada versi aktif → 404 TERMS_NOT_AVAILABLE', async () => {
      termsVersionRepository.findOne.mockResolvedValue(null);
      await expect(service.findActive('vendor')).rejects.toMatchObject({
        response: { code: 'TERMS_NOT_AVAILABLE' },
      });
    });
  });

  describe('recordAcceptance (dipakai saat register)', () => {
    it('menyimpan persetujuan versi aktif beserta IP & user agent', async () => {
      txTermsRepository.findOne.mockResolvedValue(activeCustomer);

      await service.recordAcceptance(
        manager as any,
        5,
        TermsType.CUSTOMER,
        2,
        meta,
      );

      expect(txAcceptanceRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 5,
          termsVersionId: 2,
          ipAddress: '10.0.0.1',
          userAgent: 'jest',
          acceptedAt: expect.any(Date),
        }),
      );
    });

    it('versi yang sudah tidak aktif → 409 TERMS_OUTDATED', async () => {
      txTermsRepository.findOne.mockResolvedValue({
        ...activeCustomer,
        isActive: false,
      });

      await expect(
        service.recordAcceptance(
          manager as any,
          5,
          TermsType.CUSTOMER,
          2,
          meta,
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'TERMS_OUTDATED' },
      });
      expect(txAcceptanceRepository.save).not.toHaveBeenCalled();
    });

    it('S&K vendor dipakai untuk register customer → 400 TERMS_INVALID', async () => {
      txTermsRepository.findOne.mockResolvedValue({
        ...activeCustomer,
        termsType: TermsType.VENDOR,
      });

      await expect(
        service.recordAcceptance(
          manager as any,
          5,
          TermsType.CUSTOMER,
          2,
          meta,
        ),
      ).rejects.toMatchObject({
        status: 400,
        response: { code: 'TERMS_INVALID' },
      });
    });

    it('id versi tidak ada → 400 TERMS_INVALID', async () => {
      txTermsRepository.findOne.mockResolvedValue(null);

      await expect(
        service.recordAcceptance(
          manager as any,
          5,
          TermsType.CUSTOMER,
          404,
          meta,
        ),
      ).rejects.toMatchObject({ response: { code: 'TERMS_INVALID' } });
    });
  });

  describe('getMyStatus', () => {
    it('admin tidak wajib menyetujui S&K', async () => {
      callerContextService.resolve.mockResolvedValue({
        userId: 1,
        isAdmin: true,
        customerProfileId: null,
        vendorProfileId: null,
      });

      await expect(service.getMyStatus(1)).resolves.toEqual({
        requiresAcceptance: false,
        pending: [],
      });
      expect(termsVersionRepository.findOne).not.toHaveBeenCalled();
    });

    it('customer yang belum menyetujui versi aktif → pending berisi versi tersebut', async () => {
      callerContextService.resolve.mockResolvedValue({
        userId: 5,
        isAdmin: false,
        customerProfileId: 11,
        vendorProfileId: null,
      });
      termsVersionRepository.findOne.mockResolvedValue(activeCustomer);
      acceptanceRepository.exists.mockResolvedValue(false);

      await expect(service.getMyStatus(5)).resolves.toEqual({
        requiresAcceptance: true,
        pending: [activeCustomer],
      });
      expect(acceptanceRepository.exists).toHaveBeenCalledWith({
        where: { userId: 5, termsVersionId: 2 },
      });
    });

    it('sudah menyetujui versi aktif → tidak ada pending', async () => {
      callerContextService.resolve.mockResolvedValue({
        userId: 5,
        isAdmin: false,
        customerProfileId: 11,
        vendorProfileId: null,
      });
      termsVersionRepository.findOne.mockResolvedValue(activeCustomer);
      acceptanceRepository.exists.mockResolvedValue(true);

      await expect(service.getMyStatus(5)).resolves.toEqual({
        requiresAcceptance: false,
        pending: [],
      });
    });
  });

  describe('accept', () => {
    beforeEach(() => {
      callerContextService.resolve.mockResolvedValue({
        userId: 5,
        isAdmin: false,
        customerProfileId: 11,
        vendorProfileId: null,
      });
      txTermsRepository.findOne.mockResolvedValue(activeCustomer);
    });

    it('idempoten: persetujuan yang sudah ada dikembalikan tanpa insert baru', async () => {
      const existing = { id: 3, userId: 5, termsVersionId: 2 };
      txAcceptanceRepository.findOne.mockResolvedValue(existing);

      await expect(
        service.accept(5, { termsVersionId: 2 }, meta),
      ).resolves.toBe(existing);
      expect(txAcceptanceRepository.save).not.toHaveBeenCalled();
    });

    it('customer tidak bisa menyetujui S&K vendor', async () => {
      txTermsRepository.findOne.mockResolvedValue({
        ...activeCustomer,
        termsType: TermsType.VENDOR,
      });

      await expect(
        service.accept(5, { termsVersionId: 2 }, meta),
      ).rejects.toMatchObject({
        response: { code: 'TERMS_INVALID' },
      });
    });
  });

  describe('create', () => {
    const dto = {
      termsType: TermsType.CUSTOMER,
      version: '1.1',
      title: 'Syarat & Ketentuan Pengguna',
      content: [{ kind: 'paragraph' as const, text: 'Pasal 1' }],
    };

    it('menghitung content_hash dan default tidak aktif', async () => {
      const saved = await service.create(dto, 1);

      expect(saved).toMatchObject({
        isActive: false,
        createdBy: 1,
        contentHash: hashTermsContent(dto.title, dto.content),
      });
      expect(txTermsRepository.update).not.toHaveBeenCalled();
    });

    it('activate=true menonaktifkan versi aktif lama untuk jenis yang sama', async () => {
      const saved = await service.create({ ...dto, activate: true }, 1);

      expect(txTermsRepository.update).toHaveBeenNthCalledWith(
        1,
        { termsType: TermsType.CUSTOMER, isActive: true },
        { isActive: false },
      );
      expect(txTermsRepository.update).toHaveBeenNthCalledWith(
        2,
        { id: 99 },
        { isActive: true },
      );
      expect(saved.isActive).toBe(true);
    });

    it('nomor versi duplikat → 409 DUPLICATE_TERMS_VERSION', async () => {
      txTermsRepository.save.mockRejectedValueOnce({ code: '23505' });

      await expect(service.create(dto, 1)).rejects.toMatchObject({
        response: { code: 'DUPLICATE_TERMS_VERSION' },
      });
    });
  });
});
