import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, In, Repository } from 'typeorm';
import { Order } from '../orders/entities/order.entity';
import { OrderStatus } from '../orders/order-status.enum';
import { OrderPayment } from '../order-payments/entities/order-payment.entity';
import { OrderPaymentStatus } from '../order-payments/order-payment.enum';
import { CustomerProfile } from '../../master/customer-profile/entities/customer-profile.entity';
import { CallerContextService } from '../../../common/auth/caller-context.service';
import { appForbidden } from '../../../common/errors/app-error';

// Order yang batal/ditolak tidak lagi menjadi beban anggaran.
export const NON_COMMITTED_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.CANCELLED,
  OrderStatus.REJECTED_BY_VENDOR,
];

export interface BudgetItem {
  orderId: string;
  orderNumber: string;
  category: string | null;
  productName: string;
  vendorName: string | null;
  status: string;
  eventDate: string;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
}

export interface BudgetCategorySummary {
  category: string;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  orderCount: number;
}

export interface BudgetSummary {
  budgetSet: boolean;
  totalBudget: number;
  committedAmount: number;
  verifiedPayments: number;
  remainingBudget: number;
  outstandingBills: number;
  overBudget: boolean;
  items: BudgetItem[];
  byCategory: BudgetCategorySummary[];
}

const UNCATEGORIZED = 'Lainnya';

@Injectable()
export class BudgetService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,

    @InjectRepository(OrderPayment)
    private readonly orderPaymentRepository: Repository<OrderPayment>,

    @InjectRepository(CustomerProfile)
    private readonly customerProfileRepository: Repository<CustomerProfile>,

    private readonly callerContextService: CallerContextService,
  ) {}

  //=========================== RINGKASAN BUDGET CUSTOMER (dari JWT) ======================================
  async getSummaryForCaller(
    requestUserId: number | null,
  ): Promise<BudgetSummary> {
    const caller = await this.callerContextService.resolve(requestUserId);
    if (caller.customerProfileId === null) {
      throw appForbidden('Ringkasan budget hanya tersedia untuk akun customer');
    }
    return await this.getSummary(caller.customerProfileId);
  }

  // totalBudget       = estimatedBudget profil (fallback budgetRangeMax)
  // committedAmount   = Σ totalAmount order yang tidak batal/ditolak
  // verifiedPayments  = Σ pembayaran PAID pada order tsb
  // remainingBudget   = totalBudget − committedAmount (bisa negatif → overBudget)
  // outstandingBills  = committedAmount − verifiedPayments (sisa tagihan ke vendor)
  async getSummary(customerProfileId: number): Promise<BudgetSummary> {
    const customer = await this.customerProfileRepository.findOne({
      where: { id: customerProfileId },
    });
    if (!customer) {
      throw new NotFoundException('Customer profile not found');
    }

    const orders = await this.orderRepository.find({
      where: {
        customer: { id: customerProfileId },
        active: true,
        status: Not(In(NON_COMMITTED_ORDER_STATUSES)),
      },
      relations: { vendor: true, vendorProduct: true },
      order: { eventDate: 'ASC', id: 'ASC' },
    });

    const paidByOrder = await this.getPaidAmountByOrder(
      orders.map((order) => order.id),
    );

    const items: BudgetItem[] = orders.map((order) => {
      const paidAmount = paidByOrder.get(String(order.id)) ?? 0;
      return {
        orderId: order.id,
        orderNumber: order.orderNumber,
        category: order.vendorProduct?.category ?? null,
        productName: order.productName,
        vendorName: order.vendor?.businessName ?? null,
        status: order.status,
        eventDate: order.eventDate,
        totalAmount: order.totalAmount,
        paidAmount,
        outstandingAmount: Math.max(order.totalAmount - paidAmount, 0),
      };
    });

    const categoryMap = new Map<string, BudgetCategorySummary>();
    for (const item of items) {
      const key = item.category?.trim() || UNCATEGORIZED;
      const current = categoryMap.get(key) ?? {
        category: key,
        totalAmount: 0,
        paidAmount: 0,
        outstandingAmount: 0,
        orderCount: 0,
      };
      current.totalAmount += item.totalAmount;
      current.paidAmount += item.paidAmount;
      current.outstandingAmount += item.outstandingAmount;
      current.orderCount += 1;
      categoryMap.set(key, current);
    }

    const rawBudget =
      customer.estimatedBudget ?? customer.budgetRangeMax ?? null;
    const totalBudget =
      rawBudget !== null && rawBudget !== undefined ? Number(rawBudget) : 0;
    const committedAmount = items.reduce(
      (sum, item) => sum + item.totalAmount,
      0,
    );
    const verifiedPayments = items.reduce(
      (sum, item) => sum + item.paidAmount,
      0,
    );
    const remainingBudget = totalBudget - committedAmount;

    return {
      budgetSet: rawBudget !== null && rawBudget !== undefined,
      totalBudget,
      committedAmount,
      verifiedPayments,
      remainingBudget,
      outstandingBills: items.reduce(
        (sum, item) => sum + item.outstandingAmount,
        0,
      ),
      overBudget: totalBudget > 0 && remainingBudget < 0,
      items,
      byCategory: [...categoryMap.values()].sort(
        (a, b) => b.totalAmount - a.totalAmount,
      ),
    };
  }
  //========================================================================================

  private async getPaidAmountByOrder(
    orderIds: string[],
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (!orderIds.length) {
      return result;
    }

    const rows = await this.orderPaymentRepository
      .createQueryBuilder('payment')
      .innerJoin('payment.order', 'o')
      .select('o.id', 'orderId')
      .addSelect('COALESCE(SUM(payment.amount), 0)', 'paid')
      .where('o.id IN (:...orderIds)', { orderIds })
      .andWhere('payment.status = :paid', { paid: OrderPaymentStatus.PAID })
      .groupBy('o.id')
      .getRawMany<{ orderId: string; paid: string }>();

    for (const row of rows) {
      result.set(String(row.orderId), Number(row.paid));
    }
    return result;
  }
}
