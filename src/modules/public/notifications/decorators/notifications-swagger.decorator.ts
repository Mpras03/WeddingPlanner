import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiQuery,
  ApiOkResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
} from '@nestjs/swagger';
import { NotificationType } from '../notification-type.enum';

const sampleNotification = {
  id: '1',
  user: { id: 5 },
  type: NotificationType.ORDER_CONFIRMED,
  title: 'Pesanan dikonfirmasi',
  message:
    'Vendor Kencana Wedding Organizer telah mengonfirmasi pesanan Anda #PYW-260601-A1B2',
  referenceTable: 'orders',
  referenceId: '1',
  actionUrl: '/customer/orders/1',
  isRead: false,
  readAt: null,
  active: true,
  createdBy: null,
  createdAt: '2026-08-02T11:00:00.000Z',
  modifiedBy: null,
  modifiedAt: null,
};

export function ApiFindAllNotification() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get All Notification',
      description:
        'Mengembalikan daftar notifikasi milik user yang login, dengan pagination dan jumlah notifikasi yang belum dibaca (unreadCount).',
    }),
    ApiQuery({
      name: 'isRead',
      required: false,
      type: Boolean,
      description: 'Filter berdasarkan status baca',
    }),
    ApiQuery({
      name: 'pageNumber',
      required: false,
      type: Number,
      description: 'Halaman yang ingin ditampilkan (default: 1)',
      example: 1,
    }),
    ApiQuery({
      name: 'pageSize',
      required: false,
      type: Number,
      description: 'Jumlah data per halaman (default: 10)',
      example: 10,
    }),
    ApiOkResponse({
      description: 'Berhasil mengambil semua notifikasi dengan pagination',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get All Notification',
          data: {
            data: [sampleNotification],
            total: 1,
            pageNumber: 1,
            pageSize: 10,
            unreadCount: 1,
          },
        },
      },
    }),
  );
}

export function ApiMarkNotificationAsRead() {
  return applyDecorators(
    ApiOperation({ summary: 'Tandai Satu Notifikasi Sudah Dibaca' }),
    ApiOkResponse({
      description: 'Berhasil menandai notifikasi sebagai sudah dibaca',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Mark Notification As Read',
          data: {
            ...sampleNotification,
            isRead: true,
            readAt: '2026-08-02T12:00:00.000Z',
          },
        },
      },
    }),
    ApiForbiddenResponse({
      description: 'Notifikasi ini bukan milik caller',
      schema: {
        example: {
          statusCode: 403,
          message: 'Anda tidak berhak mengakses notifikasi ini',
          error: 'Forbidden',
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Notification tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Notification not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiMarkAllNotificationsAsRead() {
  return applyDecorators(
    ApiOperation({
      summary: 'Tandai Semua Notifikasi Milik Sendiri Sudah Dibaca',
    }),
    ApiOkResponse({
      description: 'Berhasil menandai seluruh notifikasi yang belum dibaca',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Mark All Notifications As Read',
          data: { updated: 4 },
        },
      },
    }),
  );
}
