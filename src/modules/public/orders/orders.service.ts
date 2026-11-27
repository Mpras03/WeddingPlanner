import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  ILike,
  In,
  LessThanOrEqual,
  Repository,
} from 'typeorm';
import { Order } from './entities/order.entity';
import { CustomerProfile } from '../../master/customer-profile/entities/customer-profile.entity';
import { VendorProfile } from '../../master/vendor-profile/entities/vendor-profile.entity';
import { VendorProduct } from '../../master/vendor-products/entities/vendor-product.entity';
import { BankAccount } from '../../master/bank-accounts/entities/bank-account.entity';
import {
  todayDateString,
  VendorProductsService,
} from '../../master/vendor-products/vendor-products.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { FindAllOrderDto } from './dto/find-all-order.dto';
import { RejectOrderDto } from './dto/reject-order.dto';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { DisputeOrderDto } from './dto/dispute-order.dto';
import { ResolveDisputeOrderDto } from './dto/resolve-dispute-order.dto';
import {
  ACTIVE_ORDER_STATUSES,
  CLOSED_ORDER_STATUSES,
  CUSTOMER_CONFIRMATION_DEADLINE_DAYS,
  ORDER_STATUS_TRANSITIONS,
  OrderPaymentType,
  OrderStatus,
} from './order-status.enum';
import { OrderPaymentsService } from '../order-payments/order-payments.service';
import { OrderPayment } from '../order-payments/entities/order-payment.entity';
import {
  OrderPaymentInstallment,
  OrderPaymentStatus,
} from '../order-payments/order-payment.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/notification-type.enum';
import { NotificationActionUrl } from '../notifications/notification-action-url';
import {
  CallerContext,
  CallerContextService,
} from '../../../common/auth/caller-context.service';
import {
  AppErrorCode,
  appBadRequest,
  appConflict,
  appForbidden,
} from '../../../common/errors/app-error';

const DAY_MS = 24 * 60 * 60 * 1000;
// Jumlah order yang diproses per putaran auto-complete; sisanya diambil pada putaran berikutnya.
const AUTO_COMPLETE_BATCH_SIZE = 100;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,

    @InjectRepository(CustomerProfile)
    private readonly customerProfileRepository: Repository<CustomerProfile>,

    @InjectRepository(VendorProfile)
    private readonly vendorProfileRepository: Repository<VendorProfile>,

    @InjectRepository(VendorProduct)
    private readonly vendorProductRepository: Repository<VendorProduct>,

    @InjectRepository(BankAccount)
    private readonly bankAccountRepository: Repository<BankAccount>,

    @InjectDataSource()
    private readonly dataSource: DataSource,

    private readonly orderPaymentsService: OrderPaymentsService,
    private readonly notificationsService: NotificationsService,
    private readonly vendorProductsService: VendorProductsService,
    private readonly callerContextService: CallerContextService,
  ) {}

  //=========================== GET ALL ORDER (PAGINATION, discope ke order milik caller) ======================================
  // Customer cuma bisa lihat order miliknya sendiri, vendor cuma bisa lihat order untuk produknya
  // sendiri, admin bisa melihat semua. customerId/vendorId di query (non-admin) cuma valid kalau
  // sama dengan profile milik caller — kalau tidak dikirim, otomatis discope ke profile caller.
  async findAll(query: FindAllOrderDto, requestUserId: number | null) {
    const {
      filter,
      customerId,
      vendorId,
      status,
      pageNumber = 1,
      pageSize = 10,
    } = query;
    const caller = await this.callerContextService.resolve(requestUserId);

    let effectiveCustomerId = customerId;
    let effectiveVendorId = vendorId;

    if (!caller.isAdmin) {
      if (customerId !== undefined && customerId !== caller.customerProfileId) {
        throw appForbidden('Anda hanya dapat melihat order milik sendiri');
      }
      if (vendorId !== undefined && vendorId !== caller.vendorProfileId) {
        throw appForbidden(
          'Anda hanya dapat melihat order untuk vendor profile sendiri',
        );
      }

      if (customerId === undefined && vendorId === undefined) {
        if (caller.customerProfileId !== null) {
          effectiveCustomerId = caller.customerProfileId;
        } else if (caller.vendorProfileId !== null) {
          effectiveVendorId = caller.vendorProfileId;
        } else {
          return { data: [], total: 0, pageNumber, pageSize };
        }
      }
    }

    const [data, total] = await this.orderRepository.findAndCount({
      where: {
        ...(filter ? { orderNumber: ILike(`%${filter}%`) } : {}),
        ...(effectiveCustomerId
          ? { customer: { id: effectiveCustomerId } }
          : {}),
        ...(effectiveVendorId ? { vendor: { id: effectiveVendorId } } : {}),
        ...(status ? { status } : {}),
      },
      relations: {
        customer: true,
        vendor: true,
        vendorProduct: true,
      },
      order: {
        id: 'DESC',
      },
      skip: (pageNumber - 1) * pageSize,
      take: pageSize,
    });

    return {
      data,
      total,
      pageNumber,
      pageSize,
    };
  }
  //========================================================================================

  //=========================== GET ORDER BY ID (+ daftar order_payments & histori bukti) ======================================
  // Customer pemilik order, vendor penerima order, atau admin.
  async findOne(id: string, requestUserId: number | null) {
    const order = await this.getOrderOrThrow(id);
    const caller = await this.callerContextService.resolve(requestUserId);
    this.assertCanView(order, caller);

    return await this.buildOrderDetail(order);
  }
  //========================================================================================

  //=========================== CREATE ORDER (checkout) ======================================
  // Pemilik order (customer) selalu diambil dari token JWT, bukan dari body — mencegah customer
  // membuat order atas nama customer lain. Harga & vendor juga selalu ditentukan dari data
  // vendor_products di server, tidak pernah dipercaya dari request. Vendor penerima order harus
  // aktif & berstatus VERIFIED, dan produknya harus ACTIVE, sebelum order boleh dibuat.
  // Ketersediaan tanggal dicek ulang DI DALAM transaksi setelah baris produk dikunci
  // (SELECT ... FOR UPDATE), sehingga dua checkout bersamaan tidak bisa melebihi kapasitas.
  async create(dto: CreateOrderDto, requestUserId: number | null) {
    if (requestUserId === null) {
      throw new NotFoundException('Customer profile not found for this user');
    }

    const customer = await this.customerProfileRepository.findOne({
      where: { user: { id: requestUserId } },
    });
    if (!customer) {
      throw new NotFoundException('Customer profile not found for this user');
    }

    const vendorProduct = await this.vendorProductRepository.findOne({
      where: { id: String(dto.vendorProductId) },
      relations: { vendor: { user: true } },
    });
    if (!vendorProduct) {
      throw new NotFoundException('Vendor product not found');
    }
    if (!this.vendorProductsService.isProductOrderable(vendorProduct)) {
      throw appBadRequest(
        AppErrorCode.PRODUCT_UNAVAILABLE,
        'Produk ini sedang tidak tersedia untuk dipesan (produk tidak aktif atau vendor belum terverifikasi)',
      );
    }

    if (dto.eventDate < todayDateString()) {
      throw appBadRequest(AppErrorCode.PAST_DATE, 'Tanggal acara sudah lewat');
    }

    const bankAccount = await this.getVendorPrimaryBankAccountOrThrow(
      vendorProduct.vendor.user.id,
    );

    const amount = this.resolvePaymentAmount(dto.paymentType, vendorProduct);
    const createdBy = String(requestUserId);

    const order = await this.dataSource.transaction(async (manager) => {
      const orderRepo = manager.getRepository(Order);

      // Kunci baris produk: checkout lain untuk produk yang sama menunggu sampai transaksi ini selesai.
      const lockedProduct = await manager.findOne(VendorProduct, {
        where: { id: vendorProduct.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!lockedProduct) {
        throw new NotFoundException('Vendor product not found');
      }

      const duplicate = await orderRepo.count({
        where: {
          customer: { id: customer.id },
          vendorProduct: { id: vendorProduct.id },
          eventDate: dto.eventDate,
          status: In(ACTIVE_ORDER_STATUSES),
          active: true,
        },
      });
      if (duplicate > 0) {
        throw appConflict(
          AppErrorCode.DUPLICATE_ORDER,
          'Anda sudah memiliki pesanan aktif untuk produk ini di tanggal yang sama',
        );
      }

      const capacity = lockedProduct.maxOrdersPerDay ?? 1;
      const bookedCount = await this.vendorProductsService.countBookedOrders(
        vendorProduct.id,
        dto.eventDate,
        manager,
      );
      if (bookedCount >= capacity) {
        throw appConflict(
          AppErrorCode.DATE_FULL,
          'Tanggal sudah penuh, silakan pilih tanggal lain',
        );
      }

      const newOrder = orderRepo.create({
        orderNumber: await this.generateUniqueOrderNumber(orderRepo),
        customer,
        vendor: vendorProduct.vendor,
        vendorProduct,
        productName: vendorProduct.name,
        productPrice: vendorProduct.price,
        productMinimumDp: vendorProduct.minimumDp,
        eventDate: dto.eventDate,
        eventLocation: dto.eventLocation,
        guestCount: dto.guestCount,
        notes: dto.notes,
        paymentType: dto.paymentType,
        totalAmount: vendorProduct.price,
        status: OrderStatus.PENDING_PAYMENT,
        active: true,
        createdBy,
        createdAt: new Date(),
      });

      const savedOrder = await orderRepo.save(newOrder);

      await this.orderPaymentsService.createForOrder(
        {
          orderId: savedOrder.id,
          installment:
            dto.paymentType === OrderPaymentType.FULL
              ? OrderPaymentInstallment.FULL
              : OrderPaymentInstallment.DP,
          amount,
          bankAccountId: bankAccount.id,
          bankName: bankAccount.bankName,
          accountNumber: bankAccount.accountNumber,
          accountHolderName: bankAccount.accountHolderName,
          actorUserId: createdBy,
        },
        manager,
      );

      return savedOrder;
    });

    return await this.findOne(order.id, requestUserId);
  }
  //========================================================================================

  //=========================== KONFIRMASI ORDER (vendor menerima) ======================================
  async confirm(id: string, requestUserId: number | null) {
    const order = await this.getOrderOrThrow(id);
    await this.assertVendorOwnership(order, requestUserId);
    if (order.status === (OrderStatus.PENDING_PAYMENT as string)) {
      throw appBadRequest(
        AppErrorCode.INVALID_STATUS_TRANSITION,
        'Pesanan belum bisa dikonfirmasi karena pembayaran DP/awal belum diverifikasi. Verifikasi bukti pembayaran terlebih dahulu.',
      );
    }

    await this.transitionStatus(order, OrderStatus.CONFIRMED, requestUserId, {
      confirmedAt: new Date(),
    });

    await this.notificationsService.notify({
      userId: order.customer.user.id,
      type: NotificationType.ORDER_CONFIRMED,
      title: 'Pesanan dikonfirmasi',
      message: `Vendor ${order.vendor.businessName} telah mengonfirmasi pesanan Anda #${order.orderNumber}`,
      referenceTable: 'orders',
      referenceId: order.id,
      actionUrl: NotificationActionUrl.customerOrder(order.id),
    });

    return await this.findOne(order.id, requestUserId);
  }
  //========================================================================================

  //=========================== TOLAK ORDER (vendor menolak) ======================================
  async reject(id: string, dto: RejectOrderDto, requestUserId: number | null) {
    const order = await this.getOrderOrThrow(id);
    await this.assertVendorOwnership(order, requestUserId);

    await this.transitionStatus(
      order,
      OrderStatus.REJECTED_BY_VENDOR,
      requestUserId,
      {
        rejectReason: dto.rejectReason,
      },
    );

    await this.notificationsService.notify({
      userId: order.customer.user.id,
      type: NotificationType.ORDER_REJECTED,
      title: 'Pesanan ditolak vendor',
      message: `Vendor ${order.vendor.businessName} menolak pesanan Anda #${order.orderNumber}: ${dto.rejectReason}`,
      referenceTable: 'orders',
      referenceId: order.id,
      actionUrl: NotificationActionUrl.customerOrder(order.id),
    });

    return await this.findOne(order.id, requestUserId);
  }
  //========================================================================================

  //=========================== MULAI KERJAKAN ORDER (vendor) ======================================
  async start(id: string, requestUserId: number | null) {
    const order = await this.getOrderOrThrow(id);
    await this.assertVendorOwnership(order, requestUserId);

    await this.transitionStatus(order, OrderStatus.IN_PROGRESS, requestUserId);

    await this.notificationsService.notify({
      userId: order.customer.user.id,
      type: NotificationType.ORDER_IN_PROGRESS,
      title: 'Layanan mulai dikerjakan',
      message: `Vendor ${order.vendor.businessName} mulai mengerjakan pesanan Anda #${order.orderNumber}`,
      referenceTable: 'orders',
      referenceId: order.id,
      actionUrl: NotificationActionUrl.customerOrder(order.id),
    });

    return await this.findOne(order.id, requestUserId);
  }
  //========================================================================================

  //=========================== TANDAI LAYANAN SELESAI DIKERJAKAN (vendor, menunggu konfirmasi customer) ======================================
  async deliver(id: string, requestUserId: number | null) {
    const order = await this.getOrderOrThrow(id);
    await this.assertVendorOwnership(order, requestUserId);

    await this.transitionStatus(
      order,
      OrderStatus.WAITING_CUSTOMER_CONFIRMATION,
      requestUserId,
      {
        deliveredAt: new Date(),
      },
    );

    await this.notificationsService.notify({
      userId: order.customer.user.id,
      type: NotificationType.ORDER_DELIVERED,
      title: 'Layanan selesai, perlu konfirmasi',
      message: `Vendor ${order.vendor.businessName} menyatakan pesanan #${order.orderNumber} sudah selesai. Mohon konfirmasi dalam ${CUSTOMER_CONFIRMATION_DEADLINE_DAYS} hari, jika tidak pesanan akan otomatis diselesaikan.`,
      referenceTable: 'orders',
      referenceId: order.id,
      actionUrl: NotificationActionUrl.customerOrder(order.id),
    });

    return await this.findOne(order.id, requestUserId);
  }
  //========================================================================================

  //=========================== SELESAIKAN ORDER (customer mengonfirmasi) ======================================
  // Kalau total yang sudah PAID belum menutupi totalAmount (mis. pelunasan DP belum diverifikasi),
  // order belum boleh diselesaikan.
  async complete(id: string, requestUserId: number | null) {
    const order = await this.getOrderOrThrow(id);
    await this.assertCustomerOwnership(order, requestUserId);
    this.assertTransition(order.status, OrderStatus.COMPLETED);

    const paidAmount = await this.getPaidAmount(order.id);
    if (paidAmount < order.totalAmount) {
      throw new BadRequestException(
        'Masih ada sisa tagihan yang belum lunas, order belum bisa diselesaikan',
      );
    }

    await this.transitionStatus(order, OrderStatus.COMPLETED, requestUserId, {
      completedAt: new Date(),
    });

    await this.notificationsService.notify({
      userId: order.vendor.user.id,
      type: NotificationType.ORDER_COMPLETED_BY_CUSTOMER,
      title: 'Customer mengonfirmasi layanan selesai',
      message: `Customer telah mengonfirmasi pesanan #${order.orderNumber} selesai`,
      referenceTable: 'orders',
      referenceId: order.id,
      actionUrl: NotificationActionUrl.vendorOrder(order.id),
    });

    return await this.findOne(order.id, requestUserId);
  }
  //========================================================================================

  //=========================== AUTO-SELESAI ORDER (sistem, dipanggil scheduler) ======================================
  // Order WAITING_CUSTOMER_CONFIRMATION yang sudah lewat CUSTOMER_CONFIRMATION_DEADLINE_DAYS sejak
  // vendor menandai selesai dianggap terkonfirmasi. Aturan pelunasan sama dengan complete() manual:
  // order yang masih punya sisa tagihan dilewati (tetap menunggu) dan dicatat di log.
  // Perubahan status atomik (transitionStatus), jadi aman bila ada dua instance atau customer
  // menekan konfirmasi di saat yang sama — yang kalah cukup dilewati tanpa notifikasi ganda.
  async autoCompleteOverdueOrders(now: Date = new Date()): Promise<number> {
    const threshold = new Date(
      now.getTime() - CUSTOMER_CONFIRMATION_DEADLINE_DAYS * DAY_MS,
    );
    const overdueOrders = await this.orderRepository.find({
      where: {
        status: OrderStatus.WAITING_CUSTOMER_CONFIRMATION,
        deliveredAt: LessThanOrEqual(threshold),
      },
      relations: { customer: { user: true }, vendor: { user: true } },
      order: { deliveredAt: 'ASC' },
      take: AUTO_COMPLETE_BATCH_SIZE,
    });

    let completedCount = 0;
    for (const order of overdueOrders) {
      try {
        const paidAmount = await this.getPaidAmount(order.id);
        if (paidAmount < order.totalAmount) {
          this.logger.warn(
            `Auto-complete order #${order.orderNumber} dilewati: masih ada sisa tagihan`,
          );
          continue;
        }

        await this.transitionStatus(order, OrderStatus.COMPLETED, null, {
          completedAt: now,
        });
        completedCount++;

        await this.notificationsService.notify({
          userId: order.customer.user.id,
          type: NotificationType.ORDER_AUTO_COMPLETED,
          title: 'Pesanan otomatis diselesaikan',
          message: `Pesanan #${order.orderNumber} otomatis dinyatakan selesai karena tidak ada konfirmasi dalam ${CUSTOMER_CONFIRMATION_DEADLINE_DAYS} hari.`,
          referenceTable: 'orders',
          referenceId: order.id,
          actionUrl: NotificationActionUrl.customerOrder(order.id),
        });
        await this.notificationsService.notify({
          userId: order.vendor.user.id,
          type: NotificationType.ORDER_AUTO_COMPLETED,
          title: 'Pesanan otomatis diselesaikan',
          message: `Pesanan #${order.orderNumber} otomatis dinyatakan selesai karena customer tidak mengonfirmasi dalam ${CUSTOMER_CONFIRMATION_DEADLINE_DAYS} hari.`,
          referenceTable: 'orders',
          referenceId: order.id,
          actionUrl: NotificationActionUrl.vendorOrder(order.id),
        });
      } catch (error: any) {
        // Sudah diproses request lain / error sesaat — order lain tetap lanjut, dicoba lagi di putaran berikutnya.
        this.logger.warn(
          `Auto-complete order #${order.orderNumber} dilewati: ${error.message}`,
        );
      }
    }

    return completedCount;
  }
  //========================================================================================

  //=========================== BATALKAN ORDER (customer) ======================================
  // Tagihan yang belum dibayar ikut ditutup (EXPIRED) dalam transaksi yang sama. Kalau masih ada bukti
  // transfer yang sedang diperiksa vendor, pembatalan ditolak dulu — uangnya mungkin sudah masuk,
  // jadi tunggu hasil verifikasi. Pembayaran yang sudah PAID tidak otomatis di-refund.
  async cancel(id: string, dto: CancelOrderDto, requestUserId: number | null) {
    const order = await this.getOrderOrThrow(id);
    await this.assertCustomerOwnership(order, requestUserId);
    this.assertTransition(order.status, OrderStatus.CANCELLED);

    const actorUserId = requestUserId !== null ? String(requestUserId) : null;
    await this.dataSource.transaction(async (manager) => {
      const { waitingVerificationCount } =
        await this.orderPaymentsService.closeOpenPaymentsForOrder(
          order.id,
          actorUserId,
          manager,
        );
      if (waitingVerificationCount > 0) {
        throw appConflict(
          AppErrorCode.PAYMENT_IN_REVIEW,
          'Bukti pembayaran sedang diperiksa vendor. Tunggu hasil verifikasi sebelum membatalkan pesanan.',
        );
      }

      await this.transitionStatus(
        order,
        OrderStatus.CANCELLED,
        requestUserId,
        { rejectReason: dto.reason ?? null },
        manager,
      );
    });

    const paidAmount = await this.getPaidAmount(order.id);
    const paidNote =
      paidAmount > 0
        ? ` Pembayaran yang sudah diterima: Rp${paidAmount.toLocaleString('id-ID')} — penyelesaian dana mengikuti kesepakatan dengan customer.`
        : '';
    await this.notificationsService.notify({
      userId: order.vendor.user.id,
      type: NotificationType.ORDER_CANCELLED_BY_CUSTOMER,
      title: 'Pesanan dibatalkan customer',
      message: `Customer membatalkan pesanan #${order.orderNumber}${dto.reason ? `: ${dto.reason}` : ''}.${paidNote}`,
      referenceTable: 'orders',
      referenceId: order.id,
      actionUrl: NotificationActionUrl.vendorOrder(order.id),
    });

    return await this.findOne(order.id, requestUserId);
  }
  //========================================================================================

  //=========================== AJUKAN SENGKETA (customer ATAU vendor) ======================================
  async dispute(
    id: string,
    dto: DisputeOrderDto,
    requestUserId: number | null,
  ) {
    const order = await this.getOrderOrThrow(id);
    const caller = await this.callerContextService.resolve(requestUserId);
    if (
      !this.isCustomerOwner(order, caller) &&
      !this.isVendorOwner(order, caller)
    ) {
      throw appForbidden('Anda tidak berhak mengubah order ini');
    }

    await this.transitionStatus(order, OrderStatus.DISPUTED, requestUserId, {
      rejectReason: dto.reason,
    });

    return await this.findOne(order.id, requestUserId);
  }
  //========================================================================================

  //=========================== SELESAIKAN SENGKETA (admin saja) ======================================
  async resolveDispute(
    id: string,
    dto: ResolveDisputeOrderDto,
    requestUserId: number | null,
  ) {
    await this.callerContextService.assertAdmin(requestUserId);
    const order = await this.getOrderOrThrow(id);

    await this.transitionStatus(order, dto.status, requestUserId, {
      ...(dto.status === OrderStatus.COMPLETED
        ? { completedAt: new Date() }
        : {}),
      rejectReason: dto.note ?? order.rejectReason,
    });

    return await this.findOne(order.id, requestUserId);
  }
  //========================================================================================

  //=========================== BUAT TAGIHAN PELUNASAN (customer, sisa dari DP yang sudah lunas) ======================================
  // Cuma boleh dibuat sekali per order (satu baris REMAINING), setelah ada pembayaran yang sudah
  // PAID, dan selama masih ada sisa tagihan. Baris order dikunci selama pengecekan supaya klik
  // ganda tidak membuat dua tagihan pelunasan. Rekening tujuan di-snapshot ulang dari rekening
  // utama vendor SAAT INI — bisa beda dari snapshot DP kalau vendor sempat mengganti rekening.
  async createRemainingPayment(id: string, requestUserId: number | null) {
    const order = await this.getOrderOrThrow(id);
    await this.assertCustomerOwnership(order, requestUserId);
    if (CLOSED_ORDER_STATUSES.includes(order.status as OrderStatus)) {
      throw appBadRequest(
        AppErrorCode.ORDER_CLOSED,
        'Pesanan ini sudah ditutup, tagihan pelunasan tidak dapat dibuat',
      );
    }

    const vendorProfile = await this.vendorProfileRepository.findOne({
      where: { id: order.vendor.id },
      relations: { user: true },
    });
    if (!vendorProfile) {
      throw new NotFoundException('Vendor profile not found');
    }

    const bankAccount = await this.getVendorPrimaryBankAccountOrThrow(
      vendorProfile.user.id,
    );

    await this.dataSource.transaction(async (manager) => {
      await manager.findOne(Order, {
        where: { id: order.id },
        lock: { mode: 'pessimistic_write' },
      });

      const existingPayments = await manager.find(OrderPayment, {
        where: { order: { id: order.id } },
      });

      const hasRemainingAlready = existingPayments.some(
        (payment) =>
          payment.installment === (OrderPaymentInstallment.REMAINING as string),
      );
      if (hasRemainingAlready) {
        throw appConflict(
          AppErrorCode.PAYMENT_ALREADY_PROCESSED,
          'Tagihan pelunasan untuk order ini sudah pernah dibuat — kalau sebelumnya ditolak, submit ulang bukti transfer lewat endpoint proof',
        );
      }

      const paidAmount = existingPayments
        .filter(
          (payment) => payment.status === (OrderPaymentStatus.PAID as string),
        )
        .reduce((sum, payment) => sum + payment.amount, 0);
      if (paidAmount <= 0) {
        throw new BadRequestException(
          'Belum ada pembayaran yang lunas untuk order ini',
        );
      }

      const remainingAmount = order.totalAmount - paidAmount;
      if (remainingAmount <= 0) {
        throw new BadRequestException(
          'Order ini sudah lunas, tidak perlu pelunasan lagi',
        );
      }

      await this.orderPaymentsService.createForOrder(
        {
          orderId: order.id,
          installment: OrderPaymentInstallment.REMAINING,
          amount: remainingAmount,
          bankAccountId: bankAccount.id,
          bankName: bankAccount.bankName,
          accountNumber: bankAccount.accountNumber,
          accountHolderName: bankAccount.accountHolderName,
          actorUserId: requestUserId !== null ? String(requestUserId) : null,
        },
        manager,
      );
    });

    return await this.findOne(order.id, requestUserId);
  }
  //========================================================================================

  //============================ HELPER: VALIDASI TRANSISI STATUS (ORDER_STATUS_TRANSITIONS) ==============================
  // Status yang sama dengan target (mis. klik "Konfirmasi" dua kali) → 409 ORDER_ALREADY_PROCESSED,
  // transisi lain yang tidak valid → 400 INVALID_STATUS_TRANSITION.
  private assertTransition(from: string, to: OrderStatus): void {
    const allowed = ORDER_STATUS_TRANSITIONS[from as OrderStatus] ?? [];
    if (!allowed.includes(to)) {
      if (from === (to as string)) {
        throw appConflict(
          AppErrorCode.ORDER_ALREADY_PROCESSED,
          'Pesanan ini sudah diproses sebelumnya',
        );
      }
      throw appBadRequest(
        AppErrorCode.INVALID_STATUS_TRANSITION,
        `Order tidak bisa berpindah dari status ${from} ke ${to}`,
      );
    }
  }
  //========================================================================================

  //============================ HELPER: UBAH STATUS ORDER SECARA ATOMIK ==============================
  // UPDATE ... WHERE id = :id AND status = :statusLama — kalau status sudah diubah request lain
  // (klik ganda, dua tab), affected = 0 dan request ini ditolak 409, bukan menimpa diam-diam.
  private async transitionStatus(
    order: Order,
    to: OrderStatus,
    requestUserId: number | null,
    extra: Partial<
      Pick<
        Order,
        'confirmedAt' | 'deliveredAt' | 'completedAt' | 'rejectReason'
      >
    > = {},
    manager?: EntityManager,
  ): Promise<void> {
    this.assertTransition(order.status, to);

    const repo = manager ? manager.getRepository(Order) : this.orderRepository;
    const result = await repo.update(
      { id: order.id, status: order.status },
      {
        ...extra,
        status: to,
        modifiedBy: requestUserId !== null ? String(requestUserId) : null,
        modifiedAt: new Date(),
      },
    );

    if (!result.affected) {
      throw appConflict(
        AppErrorCode.ORDER_ALREADY_PROCESSED,
        'Pesanan ini sudah diproses oleh permintaan lain, silakan muat ulang halaman',
      );
    }

    Object.assign(order, extra, { status: to });
  }
  //========================================================================================

  //============================ HELPER: CEK KEPEMILIKAN ORDER ==============================
  private isCustomerOwner(order: Order, caller: CallerContext): boolean {
    return (
      caller.customerProfileId !== null &&
      caller.customerProfileId === order.customer.id
    );
  }

  private isVendorOwner(order: Order, caller: CallerContext): boolean {
    return (
      caller.vendorProfileId !== null &&
      caller.vendorProfileId === order.vendor.id
    );
  }

  private assertCanView(order: Order, caller: CallerContext): void {
    if (
      !this.isCustomerOwner(order, caller) &&
      !this.isVendorOwner(order, caller) &&
      !caller.isAdmin
    ) {
      throw appForbidden('Anda tidak berhak mengakses order ini');
    }
  }

  private async assertVendorOwnership(
    order: Order,
    requestUserId: number | null,
  ): Promise<void> {
    const caller = await this.callerContextService.resolve(requestUserId);
    if (!this.isVendorOwner(order, caller)) {
      throw appForbidden(
        'Hanya vendor penerima pesanan yang dapat melakukan aksi ini',
      );
    }
  }

  private async assertCustomerOwnership(
    order: Order,
    requestUserId: number | null,
  ): Promise<void> {
    const caller = await this.callerContextService.resolve(requestUserId);
    if (!this.isCustomerOwner(order, caller)) {
      throw appForbidden(
        'Hanya customer pemilik pesanan yang dapat melakukan aksi ini',
      );
    }
  }
  //========================================================================================

  //============================ HELPER: SUSUN DETAIL ORDER (+ payments & ringkasan tagihan) ==============================
  private async buildOrderDetail(order: Order) {
    const payments = await this.orderPaymentsService.findAllByOrder(order.id);
    const paidAmount = payments
      .filter(
        (payment) => payment.status === (OrderPaymentStatus.PAID as string),
      )
      .reduce((sum, payment) => sum + payment.amount, 0);

    // Order batal/ditolak tidak punya kewajiban bayar lagi — sisa tagihan tidak ditampilkan.
    const isCancelled =
      order.status === (OrderStatus.CANCELLED as string) ||
      order.status === (OrderStatus.REJECTED_BY_VENDOR as string);

    // Batas konfirmasi customer — hanya relevan selama order menunggu konfirmasi (untuk countdown di FE).
    const autoCompleteAt =
      order.status === (OrderStatus.WAITING_CUSTOMER_CONFIRMATION as string) &&
      order.deliveredAt
        ? new Date(
            order.deliveredAt.getTime() +
              CUSTOMER_CONFIRMATION_DEADLINE_DAYS * DAY_MS,
          )
        : null;

    return {
      ...order,
      payments,
      paidAmount,
      autoCompleteAt,
      outstandingAmount: isCancelled
        ? 0
        : Math.max(order.totalAmount - paidAmount, 0),
    };
  }
  //========================================================================================

  //============================ HELPER: CARI REKENING UTAMA VENDOR (dipakai create & pelunasan) ==============================
  private async getVendorPrimaryBankAccountOrThrow(
    vendorUserId: number,
  ): Promise<BankAccount> {
    const bankAccount = await this.bankAccountRepository.findOne({
      where: {
        user: { id: vendorUserId },
        active: true,
        isPrimary: true,
      },
    });
    if (!bankAccount) {
      throw new BadRequestException(
        'Vendor belum melengkapi rekening bank utama, tidak bisa menerima pesanan saat ini',
      );
    }
    return bankAccount;
  }
  //========================================================================================

  //============================ HELPER: HITUNG TOTAL YANG SUDAH PAID UNTUK ORDER INI ==============================
  private async getPaidAmount(orderId: string): Promise<number> {
    const payments = await this.orderPaymentsService.findAllByOrder(orderId);

    return payments
      .filter(
        (payment) => payment.status === (OrderPaymentStatus.PAID as string),
      )
      .reduce((sum, payment) => sum + payment.amount, 0);
  }
  //========================================================================================

  //============================ HELPER: HITUNG NOMINAL TAGIHAN AWAL ==============================
  private resolvePaymentAmount(
    paymentType: OrderPaymentType,
    vendorProduct: VendorProduct,
  ): number {
    if (paymentType === OrderPaymentType.FULL) {
      return vendorProduct.price;
    }
    return vendorProduct.minimumDp && vendorProduct.minimumDp > 0
      ? vendorProduct.minimumDp
      : vendorProduct.price;
  }
  //========================================================================================

  //============================ HELPER: GENERATE ORDER NUMBER UNIK ==============================
  private async generateUniqueOrderNumber(
    orderRepo: Repository<Order>,
  ): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = this.buildOrderNumber();
      const existing = await orderRepo.findOne({
        where: { orderNumber: candidate },
      });
      if (!existing) {
        return candidate;
      }
    }
    throw new BadRequestException(
      'Gagal membuat order number unik, silakan coba lagi',
    );
  }

  private buildOrderNumber(): string {
    const now = new Date();
    const yy = String(now.getFullYear()).slice(-2);
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const random = Math.random().toString(36).slice(2, 6).toUpperCase();
    return `PYW-${yy}${mm}${dd}-${random}`;
  }
  //========================================================================================

  private async getOrderOrThrow(id: string): Promise<Order> {
    const order = await this.orderRepository.findOne({
      where: { id },
      relations: {
        customer: { user: true },
        vendor: { user: true },
        vendorProduct: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return order;
  }
}
