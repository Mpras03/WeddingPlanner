import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiForbiddenResponse,
} from '@nestjs/swagger';

const sampleByStatus = {
  PENDING_PAYMENT: 1,
  WAITING_VENDOR_CONFIRMATION: 1,
  CONFIRMED: 2,
  IN_PROGRESS: 0,
  WAITING_CUSTOMER_CONFIRMATION: 0,
  COMPLETED: 3,
  CANCELLED: 1,
  REJECTED_BY_VENDOR: 0,
  DISPUTED: 0,
};

const sampleRecentOrder = {
  id: '12',
  orderNumber: 'PYW-261003-A1B2',
  productName: 'Paket Catering Premium 500 Pax',
  status: 'CONFIRMED',
  totalAmount: 250000000,
  eventDate: '2027-06-20',
  createdAt: '2026-10-03T09:00:00.000Z',
  customer: { id: 4, fullName: 'Alya Putri' },
  vendor: { id: 3, businessName: 'Kencana Wedding Organizer' },
};

const sampleBudgetItem = {
  orderId: '12',
  orderNumber: 'PYW-261003-A1B2',
  category: 'catering',
  productName: 'Paket Catering Premium 500 Pax',
  vendorName: 'Kencana Wedding Organizer',
  status: 'CONFIRMED',
  eventDate: '2027-06-20',
  totalAmount: 90000000,
  paidAmount: 45000000,
  outstandingAmount: 45000000,
};

export function ApiGetDashboardSummary() {
  return applyDecorators(
    ApiOperation({
      summary: 'Ringkasan Dashboard (customer / vendor / admin)',
      description: `Isi data mengikuti role yang login (field \`role\` di response). Bentuk per role:
- **customer**: orders {total, active, completed, byStatus}, payments {needAction, waitingVerification}, vendorsBooked, budget {...}, tasks {total, completed, skipped, progressPercent}, recentOrders[5]
- **vendor**: products {total, active}, orders {total, incoming, inProgress, completed, byStatus}, paymentsToVerify, revenue {thisMonth, total}, rating {average, count}, recentOrders[5]
- **admin**: users {total, customers}, vendors {total, pendingVerification, verified}, paymentsPending, orders {total, active, byStatus}, openDisputes, revenue, recentOrders[5]
Revenue = total pembayaran berstatus PAID (uang langsung masuk ke rekening vendor).`,
    }),
    ApiOkResponse({
      description: 'Contoh untuk role customer',
      schema: {
        example: {
          status: true,
          message: 'Success Get Dashboard Summary',
          data: {
            role: 'customer',
            orders: {
              total: 8,
              active: 4,
              completed: 3,
              byStatus: sampleByStatus,
            },
            payments: { needAction: 1, waitingVerification: 1 },
            vendorsBooked: 3,
            budget: {
              budgetSet: true,
              totalBudget: 250000000,
              committedAmount: 168000000,
              verifiedPayments: 82000000,
              remainingBudget: 82000000,
              outstandingBills: 86000000,
            },
            tasks: {
              total: 24,
              completed: 10,
              skipped: 2,
              progressPercent: 45,
            },
            recentOrders: [sampleRecentOrder],
          },
        },
      },
    }),
    ApiForbiddenResponse({
      description:
        'Role yang diminta tidak dimiliki user, atau user belum punya profil',
    }),
  );
}

export function ApiGetBudgetSummary() {
  return applyDecorators(
    ApiOperation({
      summary: 'Ringkasan Budget Customer',
      description: `Untuk menu Budget customer (customer diambil dari JWT).
- totalBudget = estimatedBudget profil customer (fallback budgetRangeMax); budgetSet=false bila belum diisi
- committedAmount = total nilai pesanan yang tidak batal/ditolak
- verifiedPayments = total pembayaran yang sudah diverifikasi (PAID)
- remainingBudget = totalBudget − committedAmount (negatif → overBudget=true)
- outstandingBills = sisa tagihan yang belum dibayar ke vendor
- items[] = rincian per pesanan, byCategory[] = agregat per kategori produk`,
    }),
    ApiOkResponse({
      description: 'Berhasil mengambil ringkasan budget',
      schema: {
        example: {
          status: true,
          message: 'Success Get Budget Summary',
          data: {
            budgetSet: true,
            totalBudget: 250000000,
            committedAmount: 90000000,
            verifiedPayments: 45000000,
            remainingBudget: 160000000,
            outstandingBills: 45000000,
            overBudget: false,
            items: [sampleBudgetItem],
            byCategory: [
              {
                category: 'catering',
                totalAmount: 90000000,
                paidAmount: 45000000,
                outstandingAmount: 45000000,
                orderCount: 1,
              },
            ],
          },
        },
      },
    }),
    ApiForbiddenResponse({ description: 'User yang login bukan customer' }),
  );
}
