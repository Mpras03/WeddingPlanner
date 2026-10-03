import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Brackets } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  VendorProductsService,
  todayDateString,
} from './vendor-products.service';
import { VendorProduct } from './entities/vendor-product.entity';
import { VendorProfile } from '../vendor-profile/entities/vendor-profile.entity';
import { Order } from '../../public/orders/entities/order.entity';
import { VendorProductReview } from '../../public/vendor-product-reviews/entities/vendor-product-review.entity';
import { AttachmentService } from '../attachment/attachment.service';
import { CallerContextService } from '../../../common/auth/caller-context.service';
import { FindAllVendorProductDto } from './dto/find-all-vendor-product.dto';
import { CheckAvailabilityDto } from './dto/check-availability.dto';
import { OrderStatus } from '../../public/orders/order-status.enum';

// QueryBuilder palsu: semua method chain mengembalikan dirinya sendiri, Brackets dieksekusi
// supaya kondisi & parameter di dalamnya ikut tercatat.
function createQueryBuilderMock(
  result: { count?: number; many?: unknown[]; total?: number } = {},
) {
  const calls: { method: string; args: unknown[] }[] = [];
  const qb: Record<string, jest.Mock> = {};
  const chain = (method: string) =>
    jest.fn((...args: unknown[]) => {
      calls.push({ method, args });
      const condition = args[0];
      if (condition instanceof Brackets) {
        condition.whereFactory(qb as never);
      }
      return qb;
    });
  for (const method of [
    'leftJoinAndSelect',
    'leftJoin',
    'innerJoin',
    'where',
    'andWhere',
    'orWhere',
    'orderBy',
    'addOrderBy',
    'addSelect',
    'select',
    'offset',
    'limit',
    'groupBy',
  ]) {
    qb[method] = chain(method);
  }
  qb.getCount = jest.fn().mockResolvedValue(result.count ?? 0);
  qb.getManyAndCount = jest
    .fn()
    .mockResolvedValue([result.many ?? [], result.total ?? 0]);
  qb.clone = jest.fn(() => qb);
  return { qb, calls };
}

const verifiedVendor = { id: 1, active: true, status: 3 } as VendorProfile;

function product(overrides: Partial<VendorProduct> = {}): VendorProduct {
  return {
    id: '10',
    vendor: verifiedVendor,
    status: 'ACTIVE',
    active: true,
    maxOrdersPerDay: 1,
    price: 1000,
    ...overrides,
  } as VendorProduct;
}

describe('VendorProductsService', () => {
  let service: VendorProductsService;
  const vendorProductRepository = {
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const orderRepository = { createQueryBuilder: jest.fn(), count: jest.fn() };
  const reviewRepository = { find: jest.fn() };
  const attachmentService = { findAll: jest.fn() };
  const callerContextService = { resolve: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    attachmentService.findAll.mockResolvedValue({ data: [] });
    reviewRepository.find.mockResolvedValue([]);
    orderRepository.count.mockResolvedValue(0);

    const moduleRef = await Test.createTestingModule({
      providers: [
        VendorProductsService,
        {
          provide: getRepositoryToken(VendorProduct),
          useValue: vendorProductRepository,
        },
        {
          provide: getRepositoryToken(VendorProfile),
          useValue: { findOne: jest.fn() },
        },
        { provide: getRepositoryToken(Order), useValue: orderRepository },
        {
          provide: getRepositoryToken(VendorProductReview),
          useValue: reviewRepository,
        },
        { provide: AttachmentService, useValue: attachmentService },
        { provide: CallerContextService, useValue: callerContextService },
      ],
    }).compile();
    service = moduleRef.get(VendorProductsService);
  });

  describe('checkAvailability', () => {
    const futureDate = '2999-12-31';

    it('tanggal kosong → available', async () => {
      vendorProductRepository.findOne.mockResolvedValue(
        product({ maxOrdersPerDay: 2 }),
      );
      orderRepository.createQueryBuilder.mockReturnValue(
        createQueryBuilderMock({ count: 1 }).qb,
      );

      await expect(
        service.checkAvailability('10', futureDate),
      ).resolves.toMatchObject({
        available: true,
        capacity: 2,
        bookedCount: 1,
        remaining: 1,
        reason: null,
        message: 'Vendor tersedia',
      });
    });

    it('booked = kapasitas → DATE_FULL "Tanggal sudah penuh"', async () => {
      vendorProductRepository.findOne.mockResolvedValue(
        product({ maxOrdersPerDay: 1 }),
      );
      orderRepository.createQueryBuilder.mockReturnValue(
        createQueryBuilderMock({ count: 1 }).qb,
      );

      await expect(
        service.checkAvailability('10', futureDate),
      ).resolves.toMatchObject({
        available: false,
        remaining: 0,
        reason: 'DATE_FULL',
        message: 'Tanggal sudah penuh',
      });
    });

    it('tanggal lampau → PAST_DATE tanpa query order', async () => {
      vendorProductRepository.findOne.mockResolvedValue(product());

      await expect(
        service.checkAvailability('10', '2000-01-01'),
      ).resolves.toMatchObject({
        available: false,
        reason: 'PAST_DATE',
      });
      expect(orderRepository.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('produk INACTIVE / vendor belum VERIFIED → PRODUCT_UNAVAILABLE', async () => {
      vendorProductRepository.findOne.mockResolvedValue(
        product({ status: 'INACTIVE' }),
      );
      await expect(
        service.checkAvailability('10', futureDate),
      ).resolves.toMatchObject({
        reason: 'PRODUCT_UNAVAILABLE',
      });

      vendorProductRepository.findOne.mockResolvedValue(
        product({ vendor: { ...verifiedVendor, status: 2 } }),
      );
      await expect(
        service.checkAvailability('10', futureDate),
      ).resolves.toMatchObject({
        reason: 'PRODUCT_UNAVAILABLE',
      });
    });

    it('query hitung booking: status pengunci + PENDING_PAYMENT ≤ 24 jam atau bukti menunggu verifikasi', async () => {
      const { qb, calls } = createQueryBuilderMock({ count: 0 });
      orderRepository.createQueryBuilder.mockReturnValue(qb);

      const before = Date.now();
      await service.countBookedOrders('10', futureDate);

      const params = Object.assign(
        {},
        ...calls.map((call) => (call.args[1] as Record<string, unknown>) ?? {}),
      ) as Record<string, unknown>;

      expect(params.vendorProductId).toBe('10');
      expect(params.eventDate).toBe(futureDate);
      expect(params.lockingStatuses).toEqual(
        expect.arrayContaining([
          OrderStatus.CONFIRMED,
          OrderStatus.WAITING_VENDOR_CONFIRMATION,
        ]),
      );
      expect(params.lockingStatuses).not.toContain(OrderStatus.CANCELLED);
      expect(params.pendingStatus).toBe(OrderStatus.PENDING_PAYMENT);
      expect(params.waitingVerification).toBe('WAITING_VERIFICATION');

      const holdSince = (params.holdSince as Date).getTime();
      expect(before - holdSince).toBeGreaterThanOrEqual(
        24 * 60 * 60 * 1000 - 1000,
      );
      expect(before - holdSince).toBeLessThanOrEqual(
        24 * 60 * 60 * 1000 + 1000,
      );
    });
  });

  describe('findAll (filter & sorting marketplace)', () => {
    it('menerapkan semua filter + scope marketplace + sort rating', async () => {
      const { qb, calls } = createQueryBuilderMock({ many: [], total: 0 });
      vendorProductRepository.createQueryBuilder.mockReturnValue(qb);

      await service.findAll({
        filter: 'bunga',
        category: 'Wedding_Organizer, catering',
        location: 'Jakarta',
        minPrice: 100,
        maxPrice: 500,
        minCapacity: 200,
        sortBy: 'rating' as never,
        marketplace: true,
        pageNumber: 2,
        pageSize: 5,
      });

      const params = Object.assign(
        {},
        ...calls.map((call) => (call.args[1] as Record<string, unknown>) ?? {}),
      ) as Record<string, unknown>;

      expect(params).toMatchObject({
        keyword: '%bunga%',
        categories: ['wedding organizer', 'catering'],
        location: '%Jakarta%',
        minPrice: 100,
        maxPrice: 500,
        minCapacity: 200,
        marketplaceStatus: 'ACTIVE',
        verifiedStatus: 3,
      });
      expect(qb.orderBy).toHaveBeenCalledWith('sort_rating', 'DESC');
      expect(qb.offset).toHaveBeenCalledWith(5);
      expect(qb.limit).toHaveBeenCalledWith(5);
    });

    it('sort price_asc mengurutkan berdasarkan harga', async () => {
      const { qb } = createQueryBuilderMock();
      vendorProductRepository.createQueryBuilder.mockReturnValue(qb);
      await service.findAll({ sortBy: 'price_asc' as never });
      expect(qb.orderBy).toHaveBeenCalledWith('product.price', 'ASC');
    });
  });

  describe('ownership', () => {
    it('vendor lain tidak boleh menghapus produk (403)', async () => {
      vendorProductRepository.findOne.mockResolvedValue(product());
      callerContextService.resolve.mockResolvedValue({
        isAdmin: false,
        vendorProfileId: 99,
      });

      await expect(service.remove('10', 5)).rejects.toMatchObject({
        response: { statusCode: 403, code: 'FORBIDDEN_RESOURCE' },
      });
    });
  });

  describe('DTO validation', () => {
    it('sortBy di luar daftar ditolak', async () => {
      const dto = plainToInstance(FindAllVendorProductDto, { sortBy: 'xxx' });
      const errors = await validate(dto);
      expect(errors.map((error) => error.property)).toContain('sortBy');
    });

    it('marketplace="false" diparse jadi boolean false', async () => {
      const dto = plainToInstance(FindAllVendorProductDto, {
        marketplace: 'false',
      });
      expect(await validate(dto)).toHaveLength(0);
      expect(dto.marketplace).toBe(false);
    });

    it('eventDate wajib berformat YYYY-MM-DD', async () => {
      expect(
        await validate(
          plainToInstance(CheckAvailabilityDto, { eventDate: '2026-12-20' }),
        ),
      ).toHaveLength(0);
      expect(
        (
          await validate(
            plainToInstance(CheckAvailabilityDto, { eventDate: '20-12-2026' }),
          )
        ).length,
      ).toBeGreaterThan(0);
    });
  });

  it('todayDateString memformat YYYY-MM-DD lokal', () => {
    expect(todayDateString(new Date(2026, 0, 5, 23, 0))).toBe('2026-01-05');
  });
});
