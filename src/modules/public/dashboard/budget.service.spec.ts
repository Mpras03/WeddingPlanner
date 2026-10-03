import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BudgetService } from './budget.service';
import { Order } from '../orders/entities/order.entity';
import { OrderPayment } from '../order-payments/entities/order-payment.entity';
import { CustomerProfile } from '../../master/customer-profile/entities/customer-profile.entity';
import { CallerContextService } from '../../../common/auth/caller-context.service';

function paymentQueryBuilder(rows: { orderId: string; paid: string }[]) {
  const qb: Record<string, jest.Mock> = {};
  for (const method of [
    'innerJoin',
    'select',
    'addSelect',
    'where',
    'andWhere',
    'groupBy',
  ]) {
    qb[method] = jest.fn(() => qb);
  }
  qb.getRawMany = jest.fn().mockResolvedValue(rows);
  return qb;
}

describe('BudgetService', () => {
  let service: BudgetService;
  const orderRepository = { find: jest.fn() };
  const orderPaymentRepository = { createQueryBuilder: jest.fn() };
  const customerProfileRepository = { findOne: jest.fn() };
  const callerContextService = { resolve: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BudgetService,
        { provide: getRepositoryToken(Order), useValue: orderRepository },
        {
          provide: getRepositoryToken(OrderPayment),
          useValue: orderPaymentRepository,
        },
        {
          provide: getRepositoryToken(CustomerProfile),
          useValue: customerProfileRepository,
        },
        { provide: CallerContextService, useValue: callerContextService },
      ],
    }).compile();
    service = moduleRef.get(BudgetService);
  });

  it('menghitung total, terverifikasi, sisa anggaran, sisa tagihan & per kategori', async () => {
    customerProfileRepository.findOne.mockResolvedValue({
      id: 2,
      estimatedBudget: 250000000,
    });
    orderRepository.find.mockResolvedValue([
      {
        id: '1',
        orderNumber: 'A',
        productName: 'Catering',
        status: 'CONFIRMED',
        eventDate: '2027-01-01',
        totalAmount: 90000000,
        vendor: { businessName: 'V1' },
        vendorProduct: { category: 'catering' },
      },
      {
        id: '2',
        orderNumber: 'B',
        productName: 'Dekor',
        status: 'PENDING_PAYMENT',
        eventDate: '2027-01-01',
        totalAmount: 50000000,
        vendor: { businessName: 'V2' },
        vendorProduct: { category: 'decoration' },
      },
      {
        id: '3',
        orderNumber: 'C',
        productName: 'Catering 2',
        status: 'COMPLETED',
        eventDate: '2027-01-01',
        totalAmount: 10000000,
        vendor: { businessName: 'V3' },
        vendorProduct: { category: 'catering' },
      },
    ]);
    orderPaymentRepository.createQueryBuilder.mockReturnValue(
      paymentQueryBuilder([
        { orderId: '1', paid: '45000000' },
        { orderId: '3', paid: '10000000' },
      ]),
    );

    const result = await service.getSummary(2);

    expect(result).toMatchObject({
      budgetSet: true,
      totalBudget: 250000000,
      committedAmount: 150000000,
      verifiedPayments: 55000000,
      remainingBudget: 100000000,
      outstandingBills: 95000000,
      overBudget: false,
    });
    expect(result.items.find((item) => item.orderId === '2')).toMatchObject({
      paidAmount: 0,
      outstandingAmount: 50000000,
    });
    expect(result.byCategory[0]).toEqual({
      category: 'catering',
      totalAmount: 100000000,
      paidAmount: 55000000,
      outstandingAmount: 45000000,
      orderCount: 2,
    });
  });

  it('order batal/ditolak dikecualikan lewat filter query', async () => {
    customerProfileRepository.findOne.mockResolvedValue({
      id: 2,
      estimatedBudget: 1,
    });
    orderRepository.find.mockResolvedValue([]);

    await service.getSummary(2);

    const where = (
      orderRepository.find.mock.calls[0] as [{ where: { status: unknown } }]
    )[0].where;
    expect(JSON.stringify(where.status)).toContain('CANCELLED');
    expect(JSON.stringify(where.status)).toContain('REJECTED_BY_VENDOR');
    expect(orderPaymentRepository.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('estimatedBudget kosong → fallback budgetRangeMax; tanpa keduanya budgetSet=false', async () => {
    orderRepository.find.mockResolvedValue([]);

    customerProfileRepository.findOne.mockResolvedValue({
      id: 2,
      estimatedBudget: null,
      budgetRangeMax: 80000000,
    });
    await expect(service.getSummary(2)).resolves.toMatchObject({
      budgetSet: true,
      totalBudget: 80000000,
    });

    customerProfileRepository.findOne.mockResolvedValue({
      id: 2,
      estimatedBudget: null,
      budgetRangeMax: null,
    });
    await expect(service.getSummary(2)).resolves.toMatchObject({
      budgetSet: false,
      totalBudget: 0,
    });
  });

  it('melebihi anggaran → overBudget true', async () => {
    customerProfileRepository.findOne.mockResolvedValue({
      id: 2,
      estimatedBudget: 1000,
    });
    orderRepository.find.mockResolvedValue([
      {
        id: '1',
        orderNumber: 'A',
        productName: 'X',
        status: 'CONFIRMED',
        eventDate: '2027-01-01',
        totalAmount: 1500,
        vendor: null,
        vendorProduct: null,
      },
    ]);
    orderPaymentRepository.createQueryBuilder.mockReturnValue(
      paymentQueryBuilder([]),
    );

    await expect(service.getSummary(2)).resolves.toMatchObject({
      remainingBudget: -500,
      overBudget: true,
      byCategory: [expect.objectContaining({ category: 'Lainnya' })],
    });
  });

  it('bukan customer → 403', async () => {
    callerContextService.resolve.mockResolvedValue({ customerProfileId: null });
    await expect(service.getSummaryForCaller(3)).rejects.toMatchObject({
      response: { statusCode: 403 },
    });
  });
});
