import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DashboardService } from './dashboard.service';
import { BudgetService } from './budget.service';
import { DashboardRole } from './dto/dashboard-summary-query.dto';
import { Order } from '../orders/entities/order.entity';
import { OrderPayment } from '../order-payments/entities/order-payment.entity';
import { VendorProductReview } from '../vendor-product-reviews/entities/vendor-product-review.entity';
import { VendorProduct } from '../../master/vendor-products/entities/vendor-product.entity';
import { VendorProfile } from '../../master/vendor-profile/entities/vendor-profile.entity';
import { CustomerProfile } from '../../master/customer-profile/entities/customer-profile.entity';
import { User } from '../../master/users/entities/user.entity';
import { WeddingTask } from '../../master/wedding-tasks/entities/wedding-task.entity';
import { CallerContextService } from '../../../common/auth/caller-context.service';

// QueryBuilder palsu yang mengembalikan hasil berbeda sesuai jenis terminal call.
function queryBuilder(results: {
  rawMany?: unknown[];
  rawOne?: unknown;
  count?: number;
  many?: unknown[];
}) {
  const qb: Record<string, jest.Mock> = {};
  for (const method of [
    'innerJoin',
    'select',
    'addSelect',
    'where',
    'andWhere',
    'groupBy',
    'orderBy',
    'limit',
  ]) {
    qb[method] = jest.fn(() => qb);
  }
  qb.getRawMany = jest.fn().mockResolvedValue(results.rawMany ?? []);
  qb.getRawOne = jest.fn().mockResolvedValue(results.rawOne ?? {});
  qb.getCount = jest.fn().mockResolvedValue(results.count ?? 0);
  qb.getMany = jest.fn().mockResolvedValue(results.many ?? []);
  return qb;
}

describe('DashboardService', () => {
  let service: DashboardService;
  const orderRepository = { createQueryBuilder: jest.fn() };
  const orderPaymentRepository = { createQueryBuilder: jest.fn() };
  const vendorProductRepository = { count: jest.fn() };
  const vendorProfileRepository = { count: jest.fn() };
  const customerProfileRepository = { count: jest.fn() };
  const userRepository = { count: jest.fn() };
  const reviewRepository = { createQueryBuilder: jest.fn() };
  const weddingTaskRepository = { createQueryBuilder: jest.fn() };
  const callerContextService = { resolve: jest.fn() };
  const budgetService = { getSummary: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    orderRepository.createQueryBuilder.mockImplementation(() =>
      queryBuilder({
        rawMany: [
          { status: 'CONFIRMED', count: '2' },
          { status: 'COMPLETED', count: '3' },
          { status: 'WAITING_VENDOR_CONFIRMATION', count: '1' },
        ],
        rawOne: { count: '2' },
        many: [],
      }),
    );
    orderPaymentRepository.createQueryBuilder.mockImplementation(() =>
      queryBuilder({ count: 4, rawOne: { total: '7000' } }),
    );
    reviewRepository.createQueryBuilder.mockImplementation(() =>
      queryBuilder({ rawOne: { average: '4.666', count: '3' } }),
    );
    weddingTaskRepository.createQueryBuilder.mockImplementation(() =>
      queryBuilder({
        rawMany: [
          { status: 'COMPLETED', count: '5' },
          { status: 'TODO', count: '4' },
          { status: 'SKIPPED', count: '1' },
        ],
      }),
    );
    vendorProductRepository.count.mockResolvedValue(3);
    vendorProfileRepository.count.mockResolvedValue(2);
    customerProfileRepository.count.mockResolvedValue(5);
    userRepository.count.mockResolvedValue(8);
    budgetService.getSummary.mockResolvedValue({
      budgetSet: true,
      totalBudget: 100,
      committedAmount: 60,
      verifiedPayments: 20,
      remainingBudget: 40,
      outstandingBills: 40,
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        DashboardService,
        { provide: getRepositoryToken(Order), useValue: orderRepository },
        {
          provide: getRepositoryToken(OrderPayment),
          useValue: orderPaymentRepository,
        },
        {
          provide: getRepositoryToken(VendorProduct),
          useValue: vendorProductRepository,
        },
        {
          provide: getRepositoryToken(VendorProfile),
          useValue: vendorProfileRepository,
        },
        {
          provide: getRepositoryToken(CustomerProfile),
          useValue: customerProfileRepository,
        },
        { provide: getRepositoryToken(User), useValue: userRepository },
        {
          provide: getRepositoryToken(VendorProductReview),
          useValue: reviewRepository,
        },
        {
          provide: getRepositoryToken(WeddingTask),
          useValue: weddingTaskRepository,
        },
        { provide: CallerContextService, useValue: callerContextService },
        { provide: BudgetService, useValue: budgetService },
      ],
    }).compile();
    service = moduleRef.get(DashboardService);
  });

  it('customer: pesanan per status, pembayaran perlu aksi, budget & progress tugas', async () => {
    callerContextService.resolve.mockResolvedValue({
      isAdmin: false,
      customerProfileId: 2,
      vendorProfileId: null,
    });

    const result = await service.getSummary(undefined, 4);

    expect(result.role).toBe('customer');
    expect(result).toMatchObject({
      orders: { total: 6, active: 3, completed: 3 },
      payments: { needAction: 4, waitingVerification: 4 },
      vendorsBooked: 2,
      budget: { remainingBudget: 40, outstandingBills: 40 },
      tasks: { total: 10, completed: 5, skipped: 1, progressPercent: 56 },
    });
    expect(budgetService.getSummary).toHaveBeenCalledWith(2);
  });

  it('vendor: pesanan masuk, pendapatan, rating', async () => {
    callerContextService.resolve.mockResolvedValue({
      isAdmin: false,
      customerProfileId: null,
      vendorProfileId: 1,
    });

    const result = await service.getSummary(undefined, 3);

    expect(result).toMatchObject({
      role: 'vendor',
      products: { total: 3, active: 3 },
      orders: { incoming: 1, inProgress: 2, completed: 3 },
      paymentsToVerify: 4,
      revenue: { thisMonth: 7000, total: 7000 },
      rating: { average: 4.67, count: 3 },
    });
  });

  it('admin diprioritaskan bila user admin', async () => {
    callerContextService.resolve.mockResolvedValue({
      isAdmin: true,
      customerProfileId: null,
      vendorProfileId: null,
    });

    const result = await service.getSummary(undefined, 1);

    expect(result).toMatchObject({
      role: 'admin',
      users: { total: 8, customers: 5 },
      paymentsPending: 4,
      openDisputes: 0,
      revenue: 7000,
    });
  });

  it('meminta role yang tidak dimiliki → 403; user tanpa profil → 403', async () => {
    callerContextService.resolve.mockResolvedValue({
      isAdmin: false,
      customerProfileId: 2,
      vendorProfileId: null,
    });
    await expect(
      service.getSummary(DashboardRole.ADMIN, 4),
    ).rejects.toMatchObject({
      response: { statusCode: 403 },
    });

    callerContextService.resolve.mockResolvedValue({
      isAdmin: false,
      customerProfileId: null,
      vendorProfileId: null,
    });
    await expect(service.getSummary(undefined, 99)).rejects.toMatchObject({
      response: { statusCode: 403 },
    });
  });
});
