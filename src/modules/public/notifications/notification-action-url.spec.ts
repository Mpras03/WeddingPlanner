import { NotificationActionUrl } from './notification-action-url';

// Salinan aturan notificationDestination() di Frontend (src/features/notifications/rules.ts):
// hanya path internal yang diawali /<role>/, tanpa backslash, whitespace, maupun traversal.
function isAcceptedByFrontend(value: string, role: string): boolean {
  if (/[\\\s]/.test(value) || !value.startsWith(`/${role}/`)) return false;
  return !value
    .split('/')
    .some((segment) => segment === '..' || segment === '.');
}

describe('NotificationActionUrl', () => {
  it.each([
    [
      'customer',
      NotificationActionUrl.customerOrder('12'),
      '/customer/orders/12',
    ],
    ['vendor', NotificationActionUrl.vendorOrder(12), '/vendor/orders/12'],
    [
      'vendor',
      NotificationActionUrl.vendorVerificationStatus(),
      '/vendor/verification-status',
    ],
    [
      'admin',
      NotificationActionUrl.adminVendorVerification(3),
      '/admin/vendor-verification/3',
    ],
    [
      'admin',
      NotificationActionUrl.adminPaymentVerification('7'),
      '/admin/payment-verification/7',
    ],
    ['admin', NotificationActionUrl.adminOrders(), '/admin/orders'],
  ])(
    '%s → %s sesuai ROUTES FE dan lolos validasi FE',
    (role, actual, expected) => {
      expect(actual).toBe(expected);
      expect(isAcceptedByFrontend(actual, role)).toBe(true);
    },
  );
});
