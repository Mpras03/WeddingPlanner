// Setiap value dipetakan langsung ke satu baris di tabel kebutuhan notifikasi (customer/vendor/admin).
// PAYMENT_DUE_REMINDER dan TASK_DUE_REMINDER SENGAJA belum dipakai di service manapun — keduanya
// butuh scheduler/cron untuk mengecek tanggal jatuh tempo tiap hari, dan codebase ini belum punya
// infrastruktur cron sama sekali. Enum-nya disiapkan di sini supaya tidak perlu migrasi ulang nanti.
export enum NotificationType {
  // Customer
  ORDER_CONFIRMED = 'ORDER_CONFIRMED',
  ORDER_REJECTED = 'ORDER_REJECTED',
  PAYMENT_VERIFIED = 'PAYMENT_VERIFIED',
  PAYMENT_REJECTED = 'PAYMENT_REJECTED',
  PAYMENT_DUE_REMINDER = 'PAYMENT_DUE_REMINDER',
  ORDER_IN_PROGRESS = 'ORDER_IN_PROGRESS',
  ORDER_DELIVERED = 'ORDER_DELIVERED',
  TASK_DUE_REMINDER = 'TASK_DUE_REMINDER',

  // Vendor
  NEW_ORDER = 'NEW_ORDER',
  PAYMENT_PROOF_SUBMITTED = 'PAYMENT_PROOF_SUBMITTED',
  ORDER_COMPLETED_BY_CUSTOMER = 'ORDER_COMPLETED_BY_CUSTOMER',
  ORDER_AUTO_COMPLETED = 'ORDER_AUTO_COMPLETED',
  ORDER_CANCELLED_BY_CUSTOMER = 'ORDER_CANCELLED_BY_CUSTOMER',
  VENDOR_VERIFIED = 'VENDOR_VERIFIED',
  VENDOR_REJECTED = 'VENDOR_REJECTED',

  // Admin
  VENDOR_VERIFICATION_SUBMITTED = 'VENDOR_VERIFICATION_SUBMITTED',

  // Customer & vendor (percakapan pesanan)
  ORDER_MESSAGE = 'ORDER_MESSAGE',
}
