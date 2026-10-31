import { applyDecorators } from '@nestjs/common';
import {
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
} from '@nestjs/swagger';
import { CreateTermsVersionDto } from '../dto/create-terms-version.dto';
import { AcceptTermsDto } from '../dto/accept-terms.dto';

const termsVersionExample = {
  id: 1,
  termsType: 'CUSTOMER',
  version: '1.0',
  title: 'Syarat & Ketentuan Pengguna',
  content: [
    { kind: 'paragraph', text: '1.  DEFINISI DAN INTERPRETASI' },
    { kind: 'paragraph', text: '\t1.1\t"Platform" adalah situs web ...' },
  ],
  contentHash: '3f1c0e8b5d2a...e91',
  effectiveAt: '2026-10-31T00:00:00.000Z',
  isActive: true,
  createdAt: '2026-10-31T00:00:00.000Z',
  createdBy: null,
};

const forbiddenAdminResponse = ApiResponse({
  status: 403,
  description: 'Bukan admin',
  schema: {
    example: {
      statusCode: 403,
      error: 'Forbidden',
      message: 'Aksi ini hanya dapat dilakukan oleh admin',
      code: 'ADMIN_ONLY',
    },
  },
});

export function ApiFindActiveTerms() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get S&K aktif (publik, tanpa login)',
      description:
        'Dipakai halaman registrasi. id yang dikembalikan dikirim sebagai termsVersionId saat register.',
    }),
    ApiParam({
      name: 'type',
      enum: ['customer', 'vendor'],
      example: 'customer',
    }),
    ApiResponse({
      status: 200,
      description: 'Success Get Active Terms',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get Active Terms',
          data: termsVersionExample,
        },
      },
    }),
    ApiResponse({
      status: 404,
      description: 'Belum ada versi aktif untuk jenis ini',
      schema: {
        example: {
          statusCode: 404,
          error: 'Not Found',
          message: 'Syarat dan ketentuan belum tersedia',
          code: 'TERMS_NOT_AVAILABLE',
        },
      },
    }),
  );
}

export function ApiMyTermsStatus() {
  return applyDecorators(
    ApiOperation({
      summary: 'Cek apakah user login perlu menyetujui S&K versi terbaru',
      description:
        'pending berisi versi aktif yang belum disetujui. Admin selalu mendapat pending kosong.',
    }),
    ApiResponse({
      status: 200,
      description: 'Success Get Terms Status',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get Terms Status',
          data: { requiresAcceptance: true, pending: [termsVersionExample] },
        },
      },
    }),
  );
}

export function ApiAcceptTerms() {
  return applyDecorators(
    ApiOperation({
      summary:
        'Setujui S&K versi aktif (persetujuan ulang setelah S&K diperbarui)',
      description:
        'Idempoten: bila versi tersebut sudah pernah disetujui, data persetujuan yang lama dikembalikan.',
    }),
    ApiBody({ type: AcceptTermsDto }),
    ApiResponse({
      status: 201,
      description: 'Success Accept Terms',
      schema: {
        example: {
          statusCode: 201,
          message: 'Success Accept Terms',
          data: {
            id: 10,
            userId: 5,
            termsVersionId: 2,
            acceptedAt: '2026-11-02T09:00:00.000Z',
            ipAddress: '103.10.10.10',
            userAgent: 'Mozilla/5.0 ...',
          },
        },
      },
    }),
    ApiResponse({
      status: 409,
      description: 'Versi yang dikirim sudah tidak aktif',
      schema: {
        example: {
          statusCode: 409,
          error: 'Conflict',
          message:
            'Syarat dan ketentuan telah diperbarui. Silakan baca dan setujui versi terbaru.',
          code: 'TERMS_OUTDATED',
        },
      },
    }),
  );
}

export function ApiFindAllTermsVersion() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get semua versi S&K (admin)',
      description:
        'Tanpa field content. acceptanceCount = jumlah user yang menyetujui versi tersebut.',
    }),
    ApiQuery({
      name: 'termsType',
      required: false,
      enum: ['CUSTOMER', 'VENDOR'],
    }),
    ApiResponse({
      status: 200,
      description: 'Success Get All Terms Version',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get All Terms Version',
          data: [
            { ...termsVersionExample, content: undefined, acceptanceCount: 42 },
          ],
        },
      },
    }),
    forbiddenAdminResponse,
  );
}

export function ApiFindOneTermsVersion() {
  return applyDecorators(
    ApiOperation({ summary: 'Get detail versi S&K beserta isinya (admin)' }),
    ApiResponse({
      status: 200,
      description: 'Success Get Terms Version By Id',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get Terms Version By Id',
          data: termsVersionExample,
        },
      },
    }),
    forbiddenAdminResponse,
  );
}

export function ApiCreateTermsVersion() {
  return applyDecorators(
    ApiOperation({
      summary: 'Buat versi S&K baru (admin)',
      description:
        'Versi yang sudah dibuat tidak bisa diubah. contentHash dihitung otomatis. activate=true langsung menjadikannya versi aktif; ' +
        'user yang sudah terdaftar akan diminta menyetujui ulang saat membuka aplikasi.',
    }),
    ApiBody({ type: CreateTermsVersionDto }),
    ApiResponse({
      status: 201,
      description: 'Success Create Terms Version',
      schema: {
        example: {
          statusCode: 201,
          message: 'Success Create Terms Version',
          data: termsVersionExample,
        },
      },
    }),
    ApiResponse({
      status: 409,
      description: 'Nomor versi sudah dipakai untuk jenis yang sama',
      schema: {
        example: {
          statusCode: 409,
          error: 'Conflict',
          message: 'Versi 1.0 untuk CUSTOMER sudah ada',
          code: 'DUPLICATE_TERMS_VERSION',
        },
      },
    }),
    forbiddenAdminResponse,
  );
}

export function ApiActivateTermsVersion() {
  return applyDecorators(
    ApiOperation({
      summary: 'Jadikan versi S&K sebagai versi aktif (admin)',
      description:
        'Versi aktif sebelumnya untuk jenis yang sama otomatis dinonaktifkan.',
    }),
    ApiResponse({
      status: 200,
      description: 'Success Activate Terms Version',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Activate Terms Version',
          data: termsVersionExample,
        },
      },
    }),
    forbiddenAdminResponse,
  );
}
