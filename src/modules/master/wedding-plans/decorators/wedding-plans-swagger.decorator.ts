import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiNotFoundResponse,
} from '@nestjs/swagger';

const sampleWeddingPlan = {
  id: 1,
  customer: {
    id: 1,
    fullName: 'John Doe',
  },
  traditional: false,
  outdoor: false,
  useWo: true,
  autoReschedule: true,
  active: true,
  createdBy: null,
  createdAt: '2026-08-01T08:00:00.000Z',
  modifiedBy: null,
  modifiedAt: null,
};

export function ApiFindMyWeddingPlan() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get Rencana Pernikahan Milik Sendiri',
      description:
        'Mengembalikan pengaturan rencana pernikahan (toggle template adat/outdoor/WO, preferensi auto-reschedule) milik customer yang login. Kalau belum pernah dibuat, otomatis dibuatkan baris default.',
    }),
    ApiOkResponse({
      description: 'Berhasil mengambil rencana pernikahan',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get My Wedding Plan',
          data: sampleWeddingPlan,
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Customer profile milik user yang login tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Customer profile not found for this user',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiUpsertMyWeddingPlan() {
  return applyDecorators(
    ApiOperation({
      summary: 'Simpan Pengaturan Rencana Pernikahan Milik Sendiri',
      description:
        'Membuat (kalau belum ada) atau memperbarui pengaturan rencana pernikahan milik customer yang login.',
    }),
    ApiOkResponse({
      description: 'Berhasil menyimpan rencana pernikahan',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Save My Wedding Plan',
          data: {
            ...sampleWeddingPlan,
            modifiedAt: '2026-08-02T09:00:00.000Z',
          },
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Customer profile milik user yang login tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Customer profile not found for this user',
          error: 'Not Found',
        },
      },
    }),
  );
}
