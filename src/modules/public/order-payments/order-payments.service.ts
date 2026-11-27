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
  FindOptionsWhere,
  In,
  Repository,
} from 'typeorm';
import { OrderPayment } from './entities/order-payment.entity';
import { OrderPaymentProof } from './entities/order-payment-proof.entity';
import { Order } from '../orders/entities/order.entity';
import { FindAllOrderPaymentDto } from './dto/find-all-order-payment.dto';
import { RejectOrderPaymentDto } from './dto/reject-order-payment.dto';
import {
  ORDER_PAYMENT_STATUS_TRANSITIONS,
  OrderPaymentInstallment,
  OrderPaymentStatus,
} from './order-payment.enum';
import {
  CLOSED_ORDER_STATUSES,
  OrderStatus,
} from '../orders/order-status.enum';
import { AttachmentService } from '../../master/attachment/attachment.service';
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
import {
  assertValidUpload,
  PAYMENT_PROOF_MIME_TYPES,
} from '../../../common/upload/upload-validation';

export interface CreateOrderPaymentParams {
  orderId: string;
  installment: OrderPaymentInstallment;
  amount: number;
  bankAccountId: string | null;
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
  actorUserId: string | null;
}

const ORDER_PAYMENT_REFERENCE_TABLE = 'order_payments';
const PAYMENT_PROOF_ATTACHMENT_CATEGORY = 'payment_proof';

// Status pembayaran yang boleh di-submit bukti (lihat ORDER_PAYMENT_STATUS_TRANSITIONS).
const PROOF_SUBMITTABLE_STATUSES = [
  OrderPaymentStatus.WAITING_PAYMENT,
  OrderPaymentStatus.REJECTED,
];

// Tagihan yang belum dibayar — ditutup (EXPIRED) saat order dibatalkan.
const OPEN_BILL_STATUSES = [
  OrderPaymentStatus.PENDING,
  OrderPaymentStatus.WAITING_PAYMENT,
  OrderPaymentStatus.REJECTED,
];

@Injectable()
export class OrderPaymentsService {
  private readonly logger = new Logger(OrderPaymentsService.name);

  constructor(
    @InjectRepository(OrderPayment)
    private readonly orderPaymentRepository: Repository<OrderPayment>,

    @InjectRepository(OrderPaymentProof)
    private readonly orderPaymentProofRepository: Repository<OrderPaymentProof>,

    @InjectDataSource()
    private readonly dataSource: DataSource,

    private readonly attachmentService: AttachmentService,
    private readonly notificationsService: NotificationsService,
    private readonly callerContextService: CallerContextService,
  ) {}

  //=========================== GET ALL ORDER PAYMENT (PAGINATION, discope ke caller) ======================================
  // Admin melihat semua (antrean verifikasi pembayaran), customer cuma pembayaran order miliknya,
  // vendor cuma pembayaran order untuk produknya. User tanpa profile & bukan admin → list kosong.
  async findAll(query: FindAllOrderPaymentDto, requestUserId: number | null) {
    const { orderId, status, pageNumber = 1, pageSize = 10 } = query;
    const caller = await this.callerContextService.resolve(requestUserId);

    const base: FindOptionsWhere<OrderPayment> = {
      ...(orderId ? { order: { id: String(orderId) } } : {}),
      ...(status ? { status } : {}),
    };

    let where:
      | FindOptionsWhere<OrderPayment>
      | FindOptionsWhere<OrderPayment>[];
    if (caller.isAdmin) {
      where = base;
    } else {
      where = [];
      if (caller.customerProfileId !== null) {
        where.push({
          ...base,
          order: {
            ...(orderId ? { id: String(orderId) } : {}),
            customer: { id: caller.customerProfileId },
          },
        });
      }
      if (caller.vendorProfileId !== null) {
        where.push({
          ...base,
          order: {
            ...(orderId ? { id: String(orderId) } : {}),
            vendor: { id: caller.vendorProfileId },
          },
        });
      }
      if (!where.length) {
        return { data: [], total: 0, pageNumber, pageSize };
      }
    }

    const [data, total] = await this.orderPaymentRepository.findAndCount({
      where,
      relations: {
        order: {
          customer: true,
          vendor: true,
        },
      },
      order: {
        id: 'DESC',
      },
      skip: (pageNumber - 1) * pageSize,
      take: pageSize,
    });

    const dataWithProof = await Promise.all(
      data.map((payment) => this.attachProofs(payment)),
    );

    return {
      data: dataWithProof,
      total,
      pageNumber,
      pageSize,
    };
  }
  //========================================================================================

  //=========================== GET ORDER PAYMENT BY ID (+ histori bukti) ======================================
  async findOne(id: string, requestUserId: number | null) {
    const payment = await this.getPaymentOrThrow(id);
    const caller = await this.callerContextService.resolve(requestUserId);
    this.assertCanView(payment, caller);
    return await this.attachProofs(payment);
  }
  //========================================================================================

  //=========================== GET HISTORI BUKTI PEMBAYARAN ======================================
  async findProofs(id: string, requestUserId: number | null) {
    const payment = await this.getPaymentOrThrow(id);
    const caller = await this.callerContextService.resolve(requestUserId);
    this.assertCanView(payment, caller);
    return await this.buildProofHistory(payment);
  }
  //========================================================================================

  //=========================== DAFTAR PEMBAYARAN SATU ORDER (dipakai OrdersService, tanpa scope) ======================================
  // Caller (OrdersService) sudah memvalidasi ownership order-nya sendiri.
  async findAllByOrder(orderId: string) {
    const payments = await this.orderPaymentRepository.find({
      where: { order: { id: orderId } },
      order: { id: 'ASC' },
    });
    return await Promise.all(
      payments.map((payment) => this.attachProofs(payment)),
    );
  }
  //========================================================================================

  //=========================== CREATE ORDER PAYMENT (dipakai OrdersService saat checkout) ======================================
  // Rekening tujuan (bankName/accountNumber/accountHolderName) disnapshot oleh caller (OrdersService,
  // dari rekening utama vendor saat itu) — service ini cuma menyimpan apa yang diberikan, tidak
  // melakukan lookup rekening sendiri, supaya bisa dipanggil di dalam transaksi yang sama dengan
  // pembuatan order.
  async createForOrder(
    params: CreateOrderPaymentParams,
    manager?: EntityManager,
  ): Promise<OrderPayment> {
    const repo = manager
      ? manager.getRepository(OrderPayment)
      : this.orderPaymentRepository;

    const payment = repo.create({
      order: { id: params.orderId } as Order,
      installment: params.installment,
      amount: params.amount,
      bankAccount: params.bankAccountId ? { id: params.bankAccountId } : null,
      bankName: params.bankName,
      accountNumber: params.accountNumber,
      accountHolderName: params.accountHolderName,
      status: OrderPaymentStatus.WAITING_PAYMENT,
      active: true,
      createdBy: params.actorUserId,
      createdAt: new Date(),
    });

    return await repo.save(payment);
  }
  //========================================================================================

  //=========================== TUTUP TAGIHAN TERBUKA (dipakai OrdersService.cancel, di dalam transaksinya) ======================================
  // Tagihan yang belum dibayar ditandai EXPIRED supaya tidak bisa diupload bukti lagi. Pembayaran
  // yang sudah PAID tetap tercatat apa adanya — pembatalan tidak otomatis me-refund (sesuai ketentuan
  // yang ditampilkan FE saat membatalkan). Jumlah pembayaran WAITING_VERIFICATION dihitung SETELAH
  // tagihan ditutup, sehingga bukti yang masuk bersamaan dengan pembatalan tetap terdeteksi dan
  // caller bisa membatalkan transaksinya.
  async closeOpenPaymentsForOrder(
    orderId: string,
    actorUserId: string | null,
    manager: EntityManager,
  ): Promise<{ waitingVerificationCount: number }> {
    const repo = manager.getRepository(OrderPayment);
    const payments = await repo.find({ where: { order: { id: orderId } } });
    const openIds = payments
      .filter((payment) =>
        OPEN_BILL_STATUSES.includes(payment.status as OrderPaymentStatus),
      )
      .map((payment) => payment.id);

    if (openIds.length) {
      await repo.update(
        { id: In(openIds), status: In(OPEN_BILL_STATUSES) },
        {
          status: OrderPaymentStatus.EXPIRED,
          modifiedBy: actorUserId,
          modifiedAt: new Date(),
        },
      );
    }

    const waitingVerificationCount = await repo.count({
      where: {
        order: { id: orderId },
        status: OrderPaymentStatus.WAITING_VERIFICATION,
      },
    });
    return { waitingVerificationCount };
  }
  //========================================================================================

  //=========================== SUBMIT / UPLOAD ULANG BUKTI PEMBAYARAN (customer) ======================================
  // Bukti lama TIDAK dihapus — setiap upload menjadi satu baris histori di order_payment_proofs
  // (lengkap dengan status & alasan tolak per percobaan). Cuma customer pemilik order yang boleh
  // submit, dan cuma valid dari WAITING_PAYMENT/REJECTED. Perubahan status dilakukan atomik
  // (UPDATE ... WHERE status IN (...)) supaya double-submit tidak membuat dua bukti menunggu verifikasi.
  async submitProof(
    id: string,
    file: Express.Multer.File | undefined,
    requestUserId: number | null,
  ) {
    if (!file) {
      throw new BadRequestException('File bukti pembayaran wajib diisi');
    }

    const payment = await this.getPaymentOrThrow(id);
    const caller = await this.callerContextService.resolve(requestUserId);
    if (
      caller.customerProfileId === null ||
      caller.customerProfileId !== payment.order.customer.id
    ) {
      throw appForbidden('Anda tidak berhak mengubah pembayaran ini');
    }
    if (CLOSED_ORDER_STATUSES.includes(payment.order.status as OrderStatus)) {
      throw appBadRequest(
        AppErrorCode.ORDER_CLOSED,
        'Pesanan ini sudah ditutup, bukti pembayaran tidak dapat dikirim lagi',
      );
    }
    this.assertPaymentTransition(
      payment.status,
      OrderPaymentStatus.WAITING_VERIFICATION,
    );
    assertValidUpload(file, {
      allowedMimeTypes: PAYMENT_PROOF_MIME_TYPES,
      label: 'Bukti pembayaran',
    });

    const actorUserId = requestUserId !== null ? String(requestUserId) : null;

    const attachment = await this.attachmentService.create(
      file,
      {
        referenceTable: ORDER_PAYMENT_REFERENCE_TABLE,
        referenceId: Number(payment.id),
        category: PAYMENT_PROOF_ATTACHMENT_CATEGORY,
        sortOrder: 0,
      },
      actorUserId,
    );

    try {
      await this.dataSource.transaction(async (manager) => {
        const now = new Date();
        const result = await manager.update(
          OrderPayment,
          { id: payment.id, status: In(PROOF_SUBMITTABLE_STATUSES) },
          {
            status: OrderPaymentStatus.WAITING_VERIFICATION,
            paidAt: now,
            rejectReason: null,
            modifiedBy: actorUserId,
            modifiedAt: now,
          },
        );
        if (!result.affected) {
          throw appConflict(
            AppErrorCode.PAYMENT_ALREADY_PROCESSED,
            'Bukti pembayaran sudah dikirim atau pembayaran sudah diproses',
          );
        }

        await manager.save(
          manager.create(OrderPaymentProof, {
            orderPayment: { id: payment.id } as OrderPayment,
            attachmentId: attachment.id,
            status: OrderPaymentStatus.WAITING_VERIFICATION,
            submittedAt: now,
            active: true,
            createdBy: actorUserId,
            createdAt: now,
          }),
        );
      });
    } catch (error) {
      // Status gagal berubah → file yang barusan diupload jangan sampai jadi yatim.
      await this.attachmentService.remove(attachment.id).catch(() => undefined);
      throw error;
    }

    await this.notificationsService.notify({
      userId: payment.order.vendor.user.id,
      type: NotificationType.PAYMENT_PROOF_SUBMITTED,
      title: 'Bukti pembayaran perlu diperiksa',
      message: `Customer mengirim bukti pembayaran untuk pesanan #${payment.order.orderNumber}`,
      referenceTable: 'order_payments',
      referenceId: payment.id,
      actionUrl: NotificationActionUrl.vendorOrder(payment.order.id),
    });

    return await this.findOne(payment.id, requestUserId);
  }
  //========================================================================================

  //=========================== VERIFIKASI PEMBAYARAN (vendor pemilik order / admin) ======================================
  // Uang ditransfer langsung ke rekening vendor, jadi vendor penerima order (atau admin) yang berhak
  // memverifikasi. Efek samping: kalau order masih PENDING_PAYMENT, dimajukan ke
  // WAITING_VENDOR_CONFIRMATION — semuanya dalam satu transaksi dengan update atomik, sehingga
  // klik ganda / dua admin sekaligus tidak memproses pembayaran yang sama dua kali.
  async verify(id: string, requestUserId: number | null) {
    const payment = await this.getPaymentOrThrow(id);
    const caller = await this.callerContextService.resolve(requestUserId);
    this.assertCanReview(payment, caller);
    this.assertPaymentTransition(payment.status, OrderPaymentStatus.PAID);

    const actorUserId = requestUserId !== null ? String(requestUserId) : null;

    const orderAdvanced = await this.dataSource.transaction(async (manager) => {
      const now = new Date();
      const result = await manager.update(
        OrderPayment,
        { id: payment.id, status: OrderPaymentStatus.WAITING_VERIFICATION },
        {
          status: OrderPaymentStatus.PAID,
          verifiedAt: now,
          verifiedBy: actorUserId,
          modifiedBy: actorUserId,
          modifiedAt: now,
        },
      );
      if (!result.affected) {
        throw appConflict(
          AppErrorCode.PAYMENT_ALREADY_PROCESSED,
          'Pembayaran ini sudah diproses sebelumnya',
        );
      }

      await this.reviewLatestProof(
        manager,
        payment.id,
        OrderPaymentStatus.PAID,
        null,
        actorUserId,
      );

      const orderResult = await manager.update(
        Order,
        { id: payment.order.id, status: OrderStatus.PENDING_PAYMENT },
        {
          status: OrderStatus.WAITING_VENDOR_CONFIRMATION,
          modifiedBy: actorUserId,
          modifiedAt: now,
        },
      );
      return !!orderResult.affected;
    });

    await this.notificationsService.notify({
      userId: payment.order.customer.user.id,
      type: NotificationType.PAYMENT_VERIFIED,
      title: 'Pembayaran berhasil diverifikasi',
      message: `Pembayaran untuk pesanan #${payment.order.orderNumber} sudah diverifikasi`,
      referenceTable: 'order_payments',
      referenceId: payment.id,
      actionUrl: NotificationActionUrl.customerOrder(payment.order.id),
    });

    if (orderAdvanced) {
      await this.notificationsService.notify({
        userId: payment.order.vendor.user.id,
        type: NotificationType.NEW_ORDER,
        title: 'Ada pesanan baru',
        message: `Pesanan #${payment.order.orderNumber} menunggu konfirmasi Anda`,
        referenceTable: 'orders',
        referenceId: payment.order.id,
        actionUrl: NotificationActionUrl.vendorOrder(payment.order.id),
      });
    }

    return await this.findOne(payment.id, requestUserId);
  }
  //========================================================================================

  //=========================== TOLAK PEMBAYARAN (vendor pemilik order / admin) — "minta upload ulang" ======================================
  async reject(
    id: string,
    dto: RejectOrderPaymentDto,
    requestUserId: number | null,
  ) {
    const payment = await this.getPaymentOrThrow(id);
    const caller = await this.callerContextService.resolve(requestUserId);
    this.assertCanReview(payment, caller);
    this.assertPaymentTransition(payment.status, OrderPaymentStatus.REJECTED);

    const actorUserId = requestUserId !== null ? String(requestUserId) : null;

    await this.dataSource.transaction(async (manager) => {
      const now = new Date();
      const result = await manager.update(
        OrderPayment,
        { id: payment.id, status: OrderPaymentStatus.WAITING_VERIFICATION },
        {
          status: OrderPaymentStatus.REJECTED,
          rejectReason: dto.rejectReason,
          modifiedBy: actorUserId,
          modifiedAt: now,
        },
      );
      if (!result.affected) {
        throw appConflict(
          AppErrorCode.PAYMENT_ALREADY_PROCESSED,
          'Pembayaran ini sudah diproses sebelumnya',
        );
      }

      await this.reviewLatestProof(
        manager,
        payment.id,
        OrderPaymentStatus.REJECTED,
        dto.rejectReason,
        actorUserId,
      );
    });

    await this.notificationsService.notify({
      userId: payment.order.customer.user.id,
      type: NotificationType.PAYMENT_REJECTED,
      title: 'Bukti pembayaran ditolak',
      message: `Bukti pembayaran untuk pesanan #${payment.order.orderNumber} ditolak: ${dto.rejectReason}`,
      referenceTable: 'order_payments',
      referenceId: payment.id,
      actionUrl: NotificationActionUrl.customerOrder(payment.order.id),
    });

    return await this.findOne(payment.id, requestUserId);
  }
  //========================================================================================

  //============================ HELPER: VALIDASI TRANSISI STATUS (ORDER_PAYMENT_STATUS_TRANSITIONS) ==============================
  private assertPaymentTransition(from: string, to: OrderPaymentStatus): void {
    const allowed =
      ORDER_PAYMENT_STATUS_TRANSITIONS[from as OrderPaymentStatus] ?? [];
    if (!allowed.includes(to)) {
      if (
        from === (OrderPaymentStatus.PAID as string) ||
        from === (to as string)
      ) {
        throw appConflict(
          AppErrorCode.PAYMENT_ALREADY_PROCESSED,
          'Pembayaran ini sudah diproses sebelumnya',
        );
      }
      throw appBadRequest(
        AppErrorCode.INVALID_STATUS_TRANSITION,
        `Pembayaran tidak bisa berpindah dari status ${from} ke ${to}`,
      );
    }
  }
  //========================================================================================

  //============================ HELPER: VALIDASI AKSES ==============================
  // Lihat: customer pemilik order, vendor penerima order, atau admin.
  private assertCanView(payment: OrderPayment, caller: CallerContext): void {
    const isOwner =
      (caller.customerProfileId !== null &&
        caller.customerProfileId === payment.order.customer.id) ||
      (caller.vendorProfileId !== null &&
        caller.vendorProfileId === payment.order.vendor.id);
    if (!isOwner && !caller.isAdmin) {
      throw appForbidden('Anda tidak berhak mengakses pembayaran ini');
    }
  }

  // Verifikasi/tolak: vendor penerima order (uang masuk ke rekeningnya) atau admin.
  private assertCanReview(payment: OrderPayment, caller: CallerContext): void {
    const isVendorOwner =
      caller.vendorProfileId !== null &&
      caller.vendorProfileId === payment.order.vendor.id;
    if (!isVendorOwner && !caller.isAdmin) {
      throw appForbidden(
        'Hanya vendor penerima pesanan atau admin yang dapat memeriksa pembayaran ini',
      );
    }
  }
  //========================================================================================

  //============================ HELPER: TANDAI BUKTI TERAKHIR SUDAH DIPERIKSA ==============================
  private async reviewLatestProof(
    manager: EntityManager,
    paymentId: string,
    status: OrderPaymentStatus,
    rejectReason: string | null,
    actorUserId: string | null,
  ): Promise<void> {
    const latest = await manager.findOne(OrderPaymentProof, {
      where: {
        orderPayment: { id: paymentId },
        status: OrderPaymentStatus.WAITING_VERIFICATION,
      },
      order: { id: 'DESC' },
    });
    if (!latest) {
      // Data lama (sebelum tabel histori ada) — tidak ada baris proof untuk di-update.
      return;
    }

    const now = new Date();
    latest.status = status;
    latest.rejectReason = rejectReason;
    latest.reviewedAt = now;
    latest.reviewedBy = actorUserId;
    latest.modifiedBy = actorUserId;
    latest.modifiedAt = now;
    await manager.save(latest);
  }
  //========================================================================================

  //============================ HELPER: SUSUN HISTORI BUKTI PEMBAYARAN ==============================
  // Terbaru dulu. Untuk bukti yang diupload sebelum tabel order_payment_proofs ada, histori
  // disintesis dari attachment payment_proof + status/rejectReason pembayaran saat ini.
  private async buildProofHistory(payment: OrderPayment) {
    const proofs = await this.orderPaymentProofRepository.find({
      where: { orderPayment: { id: payment.id }, active: true },
      order: { id: 'DESC' },
    });

    if (proofs.length) {
      return proofs.map((proof) => ({
        id: proof.id,
        attachmentId: proof.attachmentId,
        status: proof.status,
        rejectReason: proof.rejectReason,
        submittedAt: proof.submittedAt,
        reviewedAt: proof.reviewedAt,
      }));
    }

    const legacy = await this.attachmentService.findAll({
      referenceTable: ORDER_PAYMENT_REFERENCE_TABLE,
      referenceId: Number(payment.id),
      category: PAYMENT_PROOF_ATTACHMENT_CATEGORY,
      pageNumber: 1,
      pageSize: 1,
    });
    const legacyAttachment = legacy.data[0];
    if (!legacyAttachment) {
      return [];
    }

    return [
      {
        id: null,
        attachmentId: legacyAttachment.id,
        status: payment.status,
        rejectReason: payment.rejectReason,
        submittedAt: payment.paidAt ?? legacyAttachment.createdAt,
        reviewedAt: payment.verifiedAt,
      },
    ];
  }

  private async attachProofs(payment: OrderPayment) {
    const proofs = await this.buildProofHistory(payment);
    return {
      ...payment,
      // Tetap dipertahankan untuk kompatibilitas FE: id bukti TERBARU.
      proofAttachmentId: proofs[0]?.attachmentId ?? null,
      proofs,
    };
  }
  //========================================================================================

  private async getPaymentOrThrow(id: string): Promise<OrderPayment> {
    const payment = await this.orderPaymentRepository.findOne({
      where: { id },
      relations: {
        order: { customer: { user: true }, vendor: { user: true } },
        bankAccount: true,
      },
    });

    if (!payment) {
      throw new NotFoundException('Order payment not found');
    }

    return payment;
  }
}
