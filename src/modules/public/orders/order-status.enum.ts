export enum OrderStatus {
  PENDING_PAYMENT = 'PENDING_PAYMENT',
  WAITING_VENDOR_CONFIRMATION = 'WAITING_VENDOR_CONFIRMATION',
  CONFIRMED = 'CONFIRMED',
  IN_PROGRESS = 'IN_PROGRESS',
  WAITING_CUSTOMER_CONFIRMATION = 'WAITING_CUSTOMER_CONFIRMATION',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  REJECTED_BY_VENDOR = 'REJECTED_BY_VENDOR',
  DISPUTED = 'DISPUTED',
}

export enum OrderPaymentType {
  DP = 'DP',
  FULL = 'FULL',
}

// Peta transisi status order yang valid — dipakai OrdersService untuk menolak perubahan status
// yang tidak sesuai alur (mis. mengonfirmasi order yang belum WAITING_VENDOR_CONFIRMATION).
// State di ujung alur (COMPLETED/CANCELLED/REJECTED_BY_VENDOR) sengaja tidak punya transisi lanjutan.
export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.PENDING_PAYMENT]: [
    OrderStatus.WAITING_VENDOR_CONFIRMATION,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.WAITING_VENDOR_CONFIRMATION]: [
    OrderStatus.CONFIRMED,
    OrderStatus.REJECTED_BY_VENDOR,
  ],
  [OrderStatus.CONFIRMED]: [
    OrderStatus.IN_PROGRESS,
    OrderStatus.CANCELLED,
    OrderStatus.DISPUTED,
  ],
  [OrderStatus.IN_PROGRESS]: [
    OrderStatus.WAITING_CUSTOMER_CONFIRMATION,
    OrderStatus.DISPUTED,
  ],
  [OrderStatus.WAITING_CUSTOMER_CONFIRMATION]: [
    OrderStatus.COMPLETED,
    OrderStatus.DISPUTED,
  ],
  [OrderStatus.COMPLETED]: [],
  [OrderStatus.CANCELLED]: [],
  [OrderStatus.REJECTED_BY_VENDOR]: [],
  [OrderStatus.DISPUTED]: [OrderStatus.COMPLETED, OrderStatus.CANCELLED],
};

// Status order yang "mengunci" slot tanggal acara sebuah produk (dipakai cek ketersediaan &
// validasi checkout). PENDING_PAYMENT ditangani terpisah: hanya dihitung selama masih "segar"
// (lihat PENDING_PAYMENT_HOLD_HOURS) atau bila bukti transfernya sedang menunggu verifikasi.
export const DATE_LOCKING_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.WAITING_VENDOR_CONFIRMATION,
  OrderStatus.CONFIRMED,
  OrderStatus.IN_PROGRESS,
  OrderStatus.WAITING_CUSTOMER_CONFIRMATION,
  OrderStatus.DISPUTED,
];

// Order PENDING_PAYMENT yang lebih lama dari ini tanpa bukti transfer tidak lagi menahan tanggal,
// supaya slot tidak terkunci oleh checkout yang tidak pernah dibayar.
export const PENDING_PAYMENT_HOLD_HOURS = 24;

// Batas waktu customer mengonfirmasi layanan selesai, dihitung sejak vendor menandai selesai
// (Order.deliveredAt). Lewat dari ini, order WAITING_CUSTOMER_CONFIRMATION otomatis COMPLETED.
export const CUSTOMER_CONFIRMATION_DEADLINE_DAYS = 7;

// Status order yang sudah ditutup — tidak boleh lagi menerima bukti transfer / tagihan baru.
export const CLOSED_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.COMPLETED,
  OrderStatus.CANCELLED,
  OrderStatus.REJECTED_BY_VENDOR,
];

// Status order yang dianggap "masih berjalan" (bukan terminal) — dipakai cek checkout ganda.
export const ACTIVE_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING_PAYMENT,
  ...DATE_LOCKING_ORDER_STATUSES,
];
