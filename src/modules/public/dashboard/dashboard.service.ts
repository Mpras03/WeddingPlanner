import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { Order } from '../orders/entities/order.entity';
import { OrderStatus } from '../orders/order-status.enum';
import { OrderPayment } from '../order-payments/entities/order-payment.entity';
import { OrderPaymentStatus } from '../order-payments/order-payment.enum';
import { VendorProduct } from '../../master/vendor-products/entities/vendor-product.entity';
import { VendorProductStatus } from '../../master/vendor-products/vendor-product-status.enum';
import { VendorProfile } from '../../master/vendor-profile/entities/vendor-profile.entity';
import { CustomerProfile } from '../../master/customer-profile/entities/customer-profile.entity';
import { User } from '../../master/users/entities/user.entity';
import { VendorProductReview } from '../vendor-product-reviews/entities/vendor-product-review.entity';
import { WeddingTask } from '../../master/wedding-tasks/entities/wedding-task.entity';
import { WeddingTaskStatus } from '../../master/wedding-tasks/wedding-task-status.enum';
import { Status } from '../../../common/enums/status.enum';
import {
  CallerContext,
  CallerContextService,
} from '../../../common/auth/caller-context.service';
import { appForbidden } from '../../../common/errors/app-error';
import { BudgetService } from './budget.service';
import { DashboardRole } from './dto/dashboard-summary-query.dto';

// Order yang masih berjalan dari sudut pandang pengguna (belum selesai/batal/ditolak).
const ONGOING_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING_PAYMENT,
  OrderStatus.WAITING_VENDOR_CONFIRMATION,
  OrderStatus.CONFIRMED,
  OrderStatus.IN_PROGRESS,
  OrderStatus.WAITING_CUSTOMER_CONFIRMATION,
  OrderStatus.DISPUTED,
];

// Vendor dianggap "sudah dibooking" begitu order dikonfirmasi vendor.
const BOOKED_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.CONFIRMED,
  OrderStatus.IN_PROGRESS,
  OrderStatus.WAITING_CUSTOMER_CONFIRMATION,
  OrderStatus.COMPLETED,
];

const CLOSED_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.CANCELLED,
  OrderStatus.REJECTED_BY_VENDOR,
];

const RECENT_ORDER_LIMIT = 5;

type OrderScope = { customerId?: number; vendorId?: number };

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,

    @InjectRepository(OrderPayment)
    private readonly orderPaymentRepository: Repository<OrderPayment>,

    @InjectRepository(VendorProduct)
    private readonly vendorProductRepository: Repository<VendorProduct>,

    @InjectRepository(VendorProfile)
    private readonly vendorProfileRepository: Repository<VendorProfile>,

    @InjectRepository(CustomerProfile)
    private readonly customerProfileRepository: Repository<CustomerProfile>,

    @InjectRepository(User)
    private readonly userRepository: Repository<User>,

    @InjectRepository(VendorProductReview)
    private readonly vendorProductReviewRepository: Repository<VendorProductReview>,

    @InjectRepository(WeddingTask)
    private readonly weddingTaskRepository: Repository<WeddingTask>,

    private readonly callerContextService: CallerContextService,
    private readonly budgetService: BudgetService,
  ) {}

  //=========================== RINGKASAN DASHBOARD (mengikuti role yang login) ======================================
  // Tanpa query `role`: admin → admin, punya vendor profile → vendor, punya customer profile → customer.
  // Dengan `role`: hanya boleh role yang memang dimiliki caller.
  async getSummary(
    requestedRole: DashboardRole | undefined,
    requestUserId: number | null,
  ) {
    const caller = await this.callerContextService.resolve(requestUserId);
    const role = this.resolveRole(requestedRole, caller);

    if (role === DashboardRole.ADMIN) {
      return { role, ...(await this.getAdminSummary()) };
    }
    if (role === DashboardRole.VENDOR) {
      return {
        role,
        ...(await this.getVendorSummary(caller.vendorProfileId as number)),
      };
    }
    return {
      role,
      ...(await this.getCustomerSummary(caller.customerProfileId as number)),
    };
  }
  //========================================================================================

  //=========================== CUSTOMER ======================================
  async getCustomerSummary(customerId: number) {
    const scope: OrderScope = { customerId };

    const [
      byStatus,
      paymentsNeedAction,
      paymentsWaitingVerification,
      vendorsBooked,
      budget,
      tasks,
      recentOrders,
    ] = await Promise.all([
      this.countOrdersByStatus(scope),
      this.countPayments(scope, [
        OrderPaymentStatus.WAITING_PAYMENT,
        OrderPaymentStatus.REJECTED,
      ]),
      this.countPayments(scope, [OrderPaymentStatus.WAITING_VERIFICATION]),
      this.orderQuery(scope)
        .select('COUNT(DISTINCT vendor.id)', 'count')
        .andWhere('o.status IN (:...booked)', { booked: BOOKED_ORDER_STATUSES })
        .getRawOne<{ count: string }>(),
      this.budgetService.getSummary(customerId),
      this.getTaskProgress(customerId),
      this.getRecentOrders(scope),
    ]);

    return {
      orders: {
        total: this.sum(byStatus),
        active: this.sum(byStatus, ONGOING_ORDER_STATUSES),
        completed: byStatus[OrderStatus.COMPLETED],
        byStatus,
      },
      payments: {
        needAction: paymentsNeedAction,
        waitingVerification: paymentsWaitingVerification,
      },
      vendorsBooked: Number(vendorsBooked?.count ?? 0),
      budget: {
        budgetSet: budget.budgetSet,
        totalBudget: budget.totalBudget,
        committedAmount: budget.committedAmount,
        verifiedPayments: budget.verifiedPayments,
        remainingBudget: budget.remainingBudget,
        outstandingBills: budget.outstandingBills,
      },
      tasks,
      recentOrders,
    };
  }
  //========================================================================================

  //=========================== VENDOR ======================================
  async getVendorSummary(vendorId: number) {
    const scope: OrderScope = { vendorId };
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const [
      byStatus,
      totalProducts,
      activeProducts,
      paymentsToVerify,
      revenueTotal,
      revenueThisMonth,
      rating,
      recentOrders,
    ] = await Promise.all([
      this.countOrdersByStatus(scope),
      this.vendorProductRepository.count({
        where: { vendor: { id: vendorId } },
      }),
      this.vendorProductRepository.count({
        where: {
          vendor: { id: vendorId },
          active: true,
          status: VendorProductStatus.ACTIVE,
        },
      }),
      this.countPayments(scope, [OrderPaymentStatus.WAITING_VERIFICATION]),
      this.sumPaidPayments(scope),
      this.sumPaidPayments(scope, monthStart),
      this.vendorProductReviewRepository
        .createQueryBuilder('review')
        .innerJoin('review.vendor', 'vendor')
        .select('COALESCE(AVG(review.rating), 0)', 'average')
        .addSelect('COUNT(*)', 'count')
        .where('vendor.id = :vendorId', { vendorId })
        .andWhere('review.active = true')
        .getRawOne<{ average: string; count: string }>(),
      this.getRecentOrders(scope),
    ]);

    return {
      products: { total: totalProducts, active: activeProducts },
      orders: {
        total: this.sum(byStatus),
        incoming: byStatus[OrderStatus.WAITING_VENDOR_CONFIRMATION],
        inProgress: this.sum(byStatus, [
          OrderStatus.CONFIRMED,
          OrderStatus.IN_PROGRESS,
          OrderStatus.WAITING_CUSTOMER_CONFIRMATION,
        ]),
        completed: byStatus[OrderStatus.COMPLETED],
        byStatus,
      },
      paymentsToVerify,
      revenue: {
        thisMonth: revenueThisMonth,
        total: revenueTotal,
      },
      rating: {
        average: Number(Number(rating?.average ?? 0).toFixed(2)),
        count: Number(rating?.count ?? 0),
      },
      recentOrders,
    };
  }
  //========================================================================================

  //=========================== ADMIN ======================================
  async getAdminSummary() {
    const [
      byStatus,
      totalUsers,
      totalCustomers,
      totalVendors,
      pendingVendors,
      verifiedVendors,
      paymentsPending,
      revenue,
      recentOrders,
    ] = await Promise.all([
      this.countOrdersByStatus({}),
      this.userRepository.count(),
      this.customerProfileRepository.count(),
      this.vendorProfileRepository.count(),
      this.vendorProfileRepository.count({
        where: { status: Status.PENDING_VERIFICATION },
      }),
      this.vendorProfileRepository.count({
        where: { status: Status.VERIFIED },
      }),
      this.countPayments({}, [OrderPaymentStatus.WAITING_VERIFICATION]),
      this.sumPaidPayments({}),
      this.getRecentOrders({}),
    ]);

    return {
      users: { total: totalUsers, customers: totalCustomers },
      vendors: {
        total: totalVendors,
        pendingVerification: pendingVendors,
        verified: verifiedVendors,
      },
      paymentsPending,
      orders: {
        total: this.sum(byStatus),
        active: this.sum(byStatus, ONGOING_ORDER_STATUSES),
        byStatus,
      },
      openDisputes: byStatus[OrderStatus.DISPUTED],
      // Total pembayaran terverifikasi (GMV) — uang masuk langsung ke rekening vendor.
      revenue,
      recentOrders,
    };
  }
  //========================================================================================

  //============================ HELPER: TENTUKAN ROLE DASHBOARD ==============================
  private resolveRole(
    requested: DashboardRole | undefined,
    caller: CallerContext,
  ): DashboardRole {
    const owned: DashboardRole[] = [];
    if (caller.isAdmin) owned.push(DashboardRole.ADMIN);
    if (caller.vendorProfileId !== null) owned.push(DashboardRole.VENDOR);
    if (caller.customerProfileId !== null) owned.push(DashboardRole.CUSTOMER);

    if (requested) {
      if (!owned.includes(requested)) {
        throw appForbidden(`Anda tidak memiliki akses dashboard ${requested}`);
      }
      return requested;
    }
    if (!owned.length) {
      throw appForbidden('Akun ini belum memiliki profil customer/vendor');
    }
    return owned[0];
  }
  //========================================================================================

  //============================ HELPER: QUERY AGREGAT ==============================
  private orderQuery(scope: OrderScope): SelectQueryBuilder<Order> {
    const qb = this.orderRepository
      .createQueryBuilder('o')
      .innerJoin('o.customer', 'customer')
      .innerJoin('o.vendor', 'vendor')
      .where('o.active = true');
    if (scope.customerId !== undefined) {
      qb.andWhere('customer.id = :customerId', {
        customerId: scope.customerId,
      });
    }
    if (scope.vendorId !== undefined) {
      qb.andWhere('vendor.id = :vendorId', { vendorId: scope.vendorId });
    }
    return qb;
  }

  private async countOrdersByStatus(
    scope: OrderScope,
  ): Promise<Record<OrderStatus, number>> {
    const rows = await this.orderQuery(scope)
      .select('o.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .groupBy('o.status')
      .getRawMany<{ status: string; count: string }>();

    const result = Object.fromEntries(
      Object.values(OrderStatus).map((status) => [status, 0]),
    ) as Record<OrderStatus, number>;
    for (const row of rows) {
      if (row.status in result) {
        result[row.status as OrderStatus] = Number(row.count);
      }
    }
    return result;
  }

  private paymentQuery(scope: OrderScope): SelectQueryBuilder<OrderPayment> {
    const qb = this.orderPaymentRepository
      .createQueryBuilder('payment')
      .innerJoin('payment.order', 'o')
      .innerJoin('o.customer', 'customer')
      .innerJoin('o.vendor', 'vendor')
      .where('o.active = true')
      .andWhere('o.status NOT IN (:...closed)', {
        closed: CLOSED_ORDER_STATUSES,
      });
    if (scope.customerId !== undefined) {
      qb.andWhere('customer.id = :customerId', {
        customerId: scope.customerId,
      });
    }
    if (scope.vendorId !== undefined) {
      qb.andWhere('vendor.id = :vendorId', { vendorId: scope.vendorId });
    }
    return qb;
  }

  private async countPayments(
    scope: OrderScope,
    statuses: OrderPaymentStatus[],
  ): Promise<number> {
    return await this.paymentQuery(scope)
      .andWhere('payment.status IN (:...paymentStatuses)', {
        paymentStatuses: statuses,
      })
      .getCount();
  }

  private async sumPaidPayments(
    scope: OrderScope,
    since?: Date,
  ): Promise<number> {
    const qb = this.paymentQuery(scope)
      .select('COALESCE(SUM(payment.amount), 0)', 'total')
      .andWhere('payment.status = :paid', { paid: OrderPaymentStatus.PAID });
    if (since) {
      qb.andWhere('payment.verifiedAt >= :since', { since });
    }
    const row = await qb.getRawOne<{ total: string }>();
    return Number(row?.total ?? 0);
  }

  private async getRecentOrders(scope: OrderScope) {
    const orders = await this.orderQuery(scope)
      .select([
        'o.id',
        'o.orderNumber',
        'o.productName',
        'o.status',
        'o.totalAmount',
        'o.eventDate',
        'o.createdAt',
        'customer.id',
        'customer.fullName',
        'vendor.id',
        'vendor.businessName',
      ])
      .orderBy('o.id', 'DESC')
      .limit(RECENT_ORDER_LIMIT)
      .getMany();

    return orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      productName: order.productName,
      status: order.status,
      totalAmount: order.totalAmount,
      eventDate: order.eventDate,
      createdAt: order.createdAt,
      customer: order.customer
        ? { id: order.customer.id, fullName: order.customer.fullName }
        : null,
      vendor: order.vendor
        ? { id: order.vendor.id, businessName: order.vendor.businessName }
        : null,
    }));
  }

  private async getTaskProgress(customerId: number) {
    const rows = await this.weddingTaskRepository
      .createQueryBuilder('task')
      .innerJoin('task.customer', 'customer')
      .select('task.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('customer.id = :customerId', { customerId })
      .andWhere('task.active = true')
      .groupBy('task.status')
      .getRawMany<{ status: string; count: string }>();

    const count = (status: WeddingTaskStatus) =>
      Number(rows.find((row) => row.status === (status as string))?.count ?? 0);
    const total = rows.reduce((sum, row) => sum + Number(row.count), 0);
    const completed = count(WeddingTaskStatus.COMPLETED);
    const skipped = count(WeddingTaskStatus.SKIPPED);
    const relevant = total - skipped;

    return {
      total,
      completed,
      skipped,
      progressPercent:
        relevant > 0 ? Math.round((completed / relevant) * 100) : 0,
    };
  }

  private sum(
    byStatus: Record<OrderStatus, number>,
    statuses?: OrderStatus[],
  ): number {
    return (statuses ?? (Object.keys(byStatus) as OrderStatus[])).reduce(
      (total, status) => total + (byStatus[status] ?? 0),
      0,
    );
  }
  //========================================================================================
}
