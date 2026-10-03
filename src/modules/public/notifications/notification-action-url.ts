// actionUrl selalu path internal sesuai area role penerima notifikasi — mengikuti ROUTES di
// Frontend (src/shared/config/routes.ts). FE hanya menerima path yang diawali `/<role>/` dan
// menolak URL eksternal/traversal, jadi helper ini tidak pernah menghasilkan URL absolut.
export const NotificationActionUrl = {
  customerOrder: (orderId: string | number) => `/customer/orders/${orderId}`,
  vendorOrder: (orderId: string | number) => `/vendor/orders/${orderId}`,
  vendorVerificationStatus: () => '/vendor/verification-status',
  adminVendorVerification: (vendorProfileId: string | number) =>
    `/admin/vendor-verification/${vendorProfileId}`,
  adminPaymentVerification: (paymentId: string | number) =>
    `/admin/payment-verification/${paymentId}`,
  adminOrders: () => '/admin/orders',
};
