import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiBody,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
} from '@nestjs/swagger';
import { OrderMessageSenderRole } from '../order-message.enum';

const sampleOrderMessage = {
  id: '15',
  message: 'Halo kak, apakah dekorasi bisa ditambah bunga mawar putih?',
  senderRole: OrderMessageSenderRole.CUSTOMER,
  sender: { id: 7, fullname: 'Alya Putri' },
  // true kalau pesan ini dikirim oleh user yang sedang login (untuk posisi bubble chat).
  isMine: true,
  // Sudah dibaca oleh pihak lawan bicara.
  isRead: false,
  readAt: null,
  createdAt: '2026-10-03T09:15:00.000Z',
  // Cuma id attachment — file di-load lewat GET /attachments/:id/file (blob).
  imageAttachmentIds: ['88'],
};

const forbiddenResponse = ApiForbiddenResponse({
  description:
    'Bukan customer pemilik / vendor penerima order (atau admin untuk membaca; admin hanya bisa mengirim saat order DISPUTED)',
  schema: {
    example: {
      statusCode: 403,
      error: 'Forbidden',
      message: 'Anda tidak berhak mengakses percakapan pesanan ini',
      code: 'FORBIDDEN_RESOURCE',
    },
  },
});

const notFoundResponse = ApiNotFoundResponse({
  description: 'Order tidak ditemukan',
  schema: {
    example: {
      statusCode: 404,
      message: 'Order not found',
      error: 'Not Found',
    },
  },
});

export function ApiFindAllOrderMessage() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get Riwayat Percakapan Pesanan',
      description:
        'Halaman 1 berisi pesan TERBARU; isi tiap halaman sudah diurutkan lama → baru. unreadCount = pesan dari pihak lawan yang belum dibaca. canSend = apakah user yang login boleh mengirim pesan (false bila order CANCELLED/REJECTED_BY_VENDOR atau admin di luar sengketa).',
    }),
    ApiOkResponse({
      description: 'Berhasil mengambil percakapan',
      schema: {
        example: {
          status: true,
          message: 'Success Get Order Messages',
          data: {
            data: [sampleOrderMessage],
            total: 1,
            pageNumber: 1,
            pageSize: 30,
            unreadCount: 0,
            canSend: true,
          },
        },
      },
    }),
    forbiddenResponse,
    notFoundResponse,
  );
}

export function ApiCreateOrderMessage() {
  return applyDecorators(
    ApiOperation({
      summary: 'Kirim Pesan Pesanan',
      description:
        'multipart/form-data: message (teks, opsional) dan/atau images (maks 5 file gambar). Minimal salah satu wajib. Pihak lawan menerima notifikasi ORDER_MESSAGE dengan actionUrl ke detail pesanan.',
    }),
    ApiBody({
      schema: {
        type: 'object',
        properties: {
          message: {
            type: 'string',
            example:
              'Halo kak, apakah dekorasi bisa ditambah bunga mawar putih?',
          },
          images: {
            type: 'array',
            items: { type: 'string', format: 'binary' },
            description: 'Gambar lampiran (maks 5)',
          },
        },
      },
    }),
    ApiCreatedResponse({
      description: 'Pesan terkirim',
      schema: {
        example: {
          status: true,
          message: 'Success Send Order Message',
          data: sampleOrderMessage,
        },
      },
    }),
    ApiBadRequestResponse({
      description:
        'Pesan & gambar kosong, lebih dari 5 gambar, atau lampiran bukan gambar',
    }),
    ApiConflictResponse({
      description: 'Order sudah CANCELLED / REJECTED_BY_VENDOR',
      schema: {
        example: {
          statusCode: 409,
          error: 'Conflict',
          message:
            'Pesanan ini sudah ditutup, percakapan tidak dapat dilanjutkan',
          code: 'ORDER_CLOSED',
        },
      },
    }),
    forbiddenResponse,
    notFoundResponse,
  );
}

export function ApiMarkOrderMessagesRead() {
  return applyDecorators(
    ApiOperation({
      summary: 'Tandai Pesan Pihak Lawan Sudah Dibaca',
      description:
        'Dipanggil saat user membuka bagian percakapan. Hanya menandai pesan yang dikirim pihak lawan; admin yang memantau tidak menandai apa pun.',
    }),
    ApiOkResponse({
      description: 'Berhasil menandai pesan',
      schema: {
        example: {
          status: true,
          message: 'Success Mark Order Messages As Read',
          data: { updated: 3 },
        },
      },
    }),
    forbiddenResponse,
    notFoundResponse,
  );
}
