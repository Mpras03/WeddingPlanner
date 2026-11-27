import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiQuery,
  ApiBody,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
} from '@nestjs/swagger';

const sampleVendorProfile = {
  id: 1,
  user: {
    id: 3,
    email: 'vendor@kencana-wo.com',
    fullname: 'John Doe',
  },
  businessName: 'Kencana Wedding Organizer',
  ownerName: 'John Doe',
  businessEmail: 'business@kencana-wo.com',
  businessPhone: '081234567890',
  businessAddress: 'Jl. Sudirman No. 45',
  city: 'Jakarta',
  province: 'DKI Jakarta',
  latitude: -6.2088,
  longitude: 106.8456,
  description: 'Vendor spesialis dekorasi dan katering pernikahan',
  serviceArea: 'Jabodetabek',
  logoUrl: 'https://cdn.example.com/logo/kencana-wo.jpg',
  categories: 'Catering,Wedding Organizer,Decoration',
  status: 1,
  rejectReason: null,
  isVerified: false,
  active: true,
  createdBy: null,
  createdAt: '2026-08-01T08:00:00.000Z',
  updatedBy: null,
  updatedAt: null,
};

const sampleAggregatedVendorProfile = {
  ...sampleVendorProfile,
  categories: ['Catering', 'Wedding Organizer', 'Decoration'],
  contacts: [
    {
      id: '1',
      contactType: 'WhatsApp',
      contactValue: '6281234567890',
      active: true,
    },
  ],
  bankAccounts: [
    {
      id: '1',
      bankName: 'BCA',
      accountNumber: '1234567890',
      accountHolderName: 'John Doe',
      isPrimary: true,
      active: true,
    },
  ],
  verificationDocuments: [
    {
      id: '1',
      documentType: 'NIB',
      documentNumber: '1234567890123',
      status: 2,
      rejectReason: null,
      attachmentId: '10',
    },
  ],
  // Cuma id attachment yang dikirim — file aslinya di-load dari frontend lewat GET /attachments/:id/file (blob).
  portfolioAttachmentIds: ['20', '21'],
  logoAttachmentId: '30',
};

const saveVendorProfileBodySchema = {
  type: 'object',
  required: ['userId'],
  properties: {
    userId: { type: 'integer', example: 1 },
    businessName: { type: 'string', example: 'Kencana Wedding Organizer' },
    ownerName: { type: 'string', example: 'John Doe' },
    businessEmail: { type: 'string', example: 'business@kencana-wo.com' },
    businessPhone: { type: 'string', example: '081234567890' },
    businessAddress: { type: 'string', example: 'Jl. Sudirman No. 45' },
    city: { type: 'string', example: 'Jakarta' },
    province: { type: 'string', example: 'DKI Jakarta' },
    latitude: { type: 'number', example: -6.2088 },
    longitude: { type: 'number', example: 106.8456 },
    description: {
      type: 'string',
      example: 'Vendor spesialis dekorasi dan katering pernikahan',
    },
    serviceArea: { type: 'string', example: 'Jabodetabek' },
    logoUrl: {
      type: 'string',
      example: 'https://cdn.example.com/logo/kencana-wo.jpg',
    },
    categories: {
      type: 'string',
      description: 'JSON array string, mis. ["Catering","Wedding Organizer"]',
      example: '["Catering","Wedding Organizer"]',
    },
    contacts: {
      type: 'string',
      description:
        'JSON array string, mis. [{"contactType":"WhatsApp","contactValue":"6281234567890"}]',
      example: '[{"contactType":"WhatsApp","contactValue":"6281234567890"}]',
    },
    bankAccount: {
      type: 'string',
      description:
        'JSON object string, mis. {"bankName":"BCA","accountNumber":"123","accountHolderName":"John Doe"}',
      example:
        '{"bankName":"BCA","accountNumber":"1234567890","accountHolderName":"John Doe"}',
    },
    verificationDocuments: {
      type: 'string',
      description:
        'JSON array string, mis. [{"documentType":"NIB","documentNumber":"123"}]',
      example: '[{"documentType":"NIB","documentNumber":"1234567890123"}]',
    },
    portfolioImages: {
      type: 'array',
      items: { type: 'string', format: 'binary' },
      description: 'File gambar portofolio (bisa lebih dari satu)',
    },
    verificationDocumentFiles: {
      type: 'array',
      items: { type: 'string', format: 'binary' },
      description:
        'File dokumen verifikasi, urutannya dipasangkan dengan array verificationDocuments',
    },
    removePortfolioImages: {
      type: 'boolean',
      example: false,
      description:
        'Hapus semua gambar portofolio yang ada tanpa menggantinya dengan gambar baru. Diabaikan kalau portfolioImages turut dikirim.',
    },
  },
};

// Sama seperti saveVendorProfileBodySchema, tapi tanpa userId (profile sudah diidentifikasi lewat :id).
const updateVendorProfileBodyProperties = Object.fromEntries(
  Object.entries(saveVendorProfileBodySchema.properties).filter(
    ([key]) => key !== 'userId',
  ),
);

export function ApiGetAllVendorProfile() {
  return applyDecorators(
    ApiForbiddenResponse({
      description: 'Caller bukan admin',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message: 'Aksi ini hanya dapat dilakukan oleh admin',
          code: 'ADMIN_ONLY',
        },
      },
    }),
    ApiOperation({ summary: 'Get All Vendor Profile' }),
    ApiQuery({
      name: 'filter',
      required: false,
      type: String,
      description:
        'Filter berdasarkan businessName, ownerName, city, atau province',
      example: '',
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
      description:
        'Berhasil mengambil semua data vendor profile dengan pagination',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get All Vendor Profile',
          data: {
            data: [sampleVendorProfile],
            total: 1,
            pageNumber: 1,
            pageSize: 10,
          },
        },
      },
    }),
  );
}

export function ApiGetVendorProfileById() {
  return applyDecorators(
    ApiForbiddenResponse({
      description: 'Bukan pemilik profile dan bukan admin',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message:
            'Anda tidak berhak mengakses atau mengubah vendor profile ini',
          code: 'FORBIDDEN_RESOURCE',
        },
      },
    }),
    ApiOperation({
      summary: 'Get Vendor Profile By Id',
      description:
        'Mengembalikan vendor profile beserta contacts, bankAccounts, verificationDocuments (masing-masing dengan attachmentId bila ada file terlampir), portfolioAttachmentIds, dan logoAttachmentId — bentuknya sama dengan Get Vendor Profile By User Id, selaras dengan field yang diterima save-draft/submit. Attachment hanya dikirim sebagai id — file aslinya di-load terpisah lewat GET /attachments/:id/file (blob).',
    }),
    ApiOkResponse({
      description: 'Berhasil mengambil data vendor profile berdasarkan id',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get Vendor Profile By Id',
          data: sampleAggregatedVendorProfile,
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Vendor profile tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Vendor profile not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiGetVendorProfileByUserId() {
  return applyDecorators(
    ApiForbiddenResponse({
      description: 'Bukan pemilik profile dan bukan admin',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message:
            'Anda tidak berhak mengakses atau mengubah vendor profile ini',
          code: 'FORBIDDEN_RESOURCE',
        },
      },
    }),
    ApiOperation({
      summary: 'Get Vendor Profile By User Id',
      description:
        'Mengembalikan vendor profile beserta contacts, bankAccounts, verificationDocuments (masing-masing dengan attachmentId bila ada file terlampir), portfolioAttachmentIds, dan logoAttachmentId. Attachment hanya dikirim sebagai id — file aslinya di-load terpisah lewat GET /attachments/:id/file (blob).',
    }),
    ApiOkResponse({
      description: 'Berhasil mengambil data vendor profile berdasarkan user id',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get Vendor Profile By User Id',
          data: sampleAggregatedVendorProfile,
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Vendor profile tidak ditemukan untuk user ini',
      schema: {
        example: {
          statusCode: 404,
          message: 'Vendor profile not found for this user',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiCreateVendorProfile() {
  return applyDecorators(
    ApiForbiddenResponse({
      description: 'Bukan pemilik profile dan bukan admin',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message:
            'Anda tidak berhak mengakses atau mengubah vendor profile ini',
          code: 'FORBIDDEN_RESOURCE',
        },
      },
    }),
    ApiOperation({
      summary: 'Create Vendor Profile',
      description:
        'Field status, isVerified, dan active dari body HANYA dihormati untuk admin. Untuk selain admin profil selalu dibuat sebagai DRAFT dan belum terverifikasi; verifikasi hanya lewat alur submit lalu verifikasi admin.',
    }),
    ApiCreatedResponse({
      description: 'Berhasil membuat vendor profile baru',
      schema: {
        example: {
          statusCode: 201,
          message: 'Success Create Vendor Profile',
          data: sampleVendorProfile,
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'User tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'User not found',
          error: 'Not Found',
        },
      },
    }),
    ApiConflictResponse({
      description: 'User sudah memiliki vendor profile',
      schema: {
        example: {
          statusCode: 409,
          message: 'User already has a vendor profile',
          error: 'Conflict',
        },
      },
    }),
  );
}

export function ApiUpdateVendorProfile() {
  return applyDecorators(
    ApiForbiddenResponse({
      description: 'Bukan pemilik profile dan bukan admin',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message:
            'Anda tidak berhak mengakses atau mengubah vendor profile ini',
          code: 'FORBIDDEN_RESOURCE',
        },
      },
    }),
    ApiOperation({
      summary: 'Update Vendor Profile',
      description:
        'Pure update data vendor profile (kategori, portofolio, kontak, rekening utama, dokumen verifikasi) — mirip mekanisme save-draft, tapi hanya untuk profile yang sudah ada (dicari lewat :id) dan tidak melakukan upsert. Field active hanya dihormati untuk admin. Bila vendor berstatus VERIFIED mengubah rekening utama, nama bisnis, atau menambah dokumen verifikasi, status otomatis kembali ke PENDING_VERIFICATION (isVerified=false) dan admin diberi notifikasi untuk verifikasi ulang.',
    }),
    ApiBody({
      schema: {
        type: 'object',
        properties: {
          ...updateVendorProfileBodyProperties,
          active: { type: 'boolean', example: true },
        },
      },
    }),
    ApiOkResponse({
      description: 'Berhasil mengupdate vendor profile',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Update Vendor Profile',
          data: {
            ...sampleAggregatedVendorProfile,
            updatedAt: '2026-08-01T11:00:00.000Z',
          },
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Vendor profile tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Vendor profile not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiDeleteVendorProfile() {
  return applyDecorators(
    ApiForbiddenResponse({
      description: 'Bukan pemilik profile dan bukan admin',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message:
            'Anda tidak berhak mengakses atau mengubah vendor profile ini',
          code: 'FORBIDDEN_RESOURCE',
        },
      },
    }),
    ApiOperation({ summary: 'Delete Vendor Profile' }),
    ApiNoContentResponse({ description: 'Berhasil menghapus vendor profile' }),
    ApiNotFoundResponse({
      description: 'Vendor profile tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Vendor profile not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiSaveDraftVendorProfile() {
  return applyDecorators(
    ApiForbiddenResponse({
      description: 'Bukan pemilik profile dan bukan admin',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message:
            'Anda tidak berhak mengakses atau mengubah vendor profile ini',
          code: 'FORBIDDEN_RESOURCE',
        },
      },
    }),
    ApiOperation({
      summary: 'Save Draft Vendor Profile',
      description:
        'Upsert vendor profile (kategori, portofolio, logo, kontak, rekening utama, dokumen verifikasi) dengan status selalu di-set ke Draft (1), terlepas dari status sebelumnya.',
    }),
    ApiBody({ schema: saveVendorProfileBodySchema }),
    ApiCreatedResponse({
      description: 'Berhasil menyimpan draft vendor profile',
      schema: {
        example: {
          statusCode: 201,
          message: 'Success Save Draft Vendor Profile',
          data: { ...sampleAggregatedVendorProfile, status: 1 },
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'User tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'User not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiSubmitVendorProfile() {
  return applyDecorators(
    ApiForbiddenResponse({
      description: 'Bukan pemilik profile dan bukan admin',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message:
            'Anda tidak berhak mengakses atau mengubah vendor profile ini',
          code: 'FORBIDDEN_RESOURCE',
        },
      },
    }),
    ApiOperation({
      summary: 'Submit Vendor Profile',
      description:
        'Upsert vendor profile sama seperti save-draft, tapi status selalu di-set ke Pending Verification (2) agar masuk antrean review admin.',
    }),
    ApiBody({ schema: saveVendorProfileBodySchema }),
    ApiCreatedResponse({
      description: 'Berhasil submit vendor profile untuk verifikasi',
      schema: {
        example: {
          statusCode: 201,
          message: 'Success Submit Vendor Profile',
          data: { ...sampleAggregatedVendorProfile, status: 2 },
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'User tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'User not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiVerifyVendorProfile() {
  return applyDecorators(
    ApiForbiddenResponse({
      description: 'Caller bukan admin',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message: 'Aksi ini hanya dapat dilakukan oleh admin',
          code: 'ADMIN_ONLY',
        },
      },
    }),
    ApiOperation({
      summary: 'Verifikasi Vendor (admin menyetujui)',
      description:
        'Admin menyetujui pengajuan verifikasi vendor yang sedang PENDING_VERIFICATION (status → VERIFIED, isVerified → true).',
    }),
    ApiOkResponse({
      description: 'Berhasil memverifikasi vendor',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Verify Vendor Profile',
          data: {
            ...sampleAggregatedVendorProfile,
            status: 3,
            isVerified: true,
          },
        },
      },
    }),
    ApiConflictResponse({
      description: 'Vendor profile ini tidak sedang menunggu verifikasi',
      schema: {
        example: {
          statusCode: 409,
          message: 'Vendor profile ini tidak sedang menunggu verifikasi',
          error: 'Conflict',
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Vendor profile tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Vendor profile not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiRejectVendorProfile() {
  return applyDecorators(
    ApiForbiddenResponse({
      description: 'Caller bukan admin',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message: 'Aksi ini hanya dapat dilakukan oleh admin',
          code: 'ADMIN_ONLY',
        },
      },
    }),
    ApiOperation({
      summary: 'Tolak Verifikasi Vendor (admin menolak)',
      description:
        'Admin menolak pengajuan verifikasi vendor yang sedang PENDING_VERIFICATION (status → REJECTED), disertai alasan.',
    }),
    ApiBody({
      schema: {
        type: 'object',
        required: ['rejectReason'],
        properties: {
          rejectReason: {
            type: 'string',
            example: 'Dokumen legalitas belum lengkap',
          },
        },
      },
    }),
    ApiOkResponse({
      description: 'Berhasil menolak verifikasi vendor',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Reject Vendor Profile',
          data: {
            ...sampleAggregatedVendorProfile,
            status: 4,
            isVerified: false,
            rejectReason: 'Dokumen legalitas belum lengkap',
          },
        },
      },
    }),
    ApiConflictResponse({
      description: 'Vendor profile ini tidak sedang menunggu verifikasi',
      schema: {
        example: {
          statusCode: 409,
          message: 'Vendor profile ini tidak sedang menunggu verifikasi',
          error: 'Conflict',
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Vendor profile tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Vendor profile not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiGetVendorStore() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get Profil Toko Publik',
      description:
        'Profil toko yang aman ditampilkan ke customer/vendor lain (halaman Toko vendor). Hanya vendor aktif & VERIFIED — selain itu 404 code STORE_UNAVAILABLE. Tidak berisi rekening, dokumen verifikasi, email/telepon, maupun data user. Produk: GET /vendor-products?vendorId=:id&marketplace=true. Ulasan: GET /vendor-product-reviews?vendorId=:id.',
    }),
    ApiOkResponse({
      description: 'Berhasil mengambil profil toko',
      schema: {
        example: {
          status: true,
          message: 'Success Get Vendor Store',
          data: {
            id: 3,
            businessName: 'Kencana Wedding Organizer',
            description:
              'Wedding organizer berpengalaman 10 tahun di Jabodetabek',
            city: 'Jakarta Selatan',
            province: 'DKI Jakarta',
            serviceArea: 'Jabodetabek',
            categories: ['wedding_organizer', 'catering'],
            isVerified: true,
            logoUrl: null,
            logoAttachmentId: '31',
            portfolioAttachmentIds: ['32', '33'],
            joinedAt: '2026-06-01T08:00:00.000Z',
            stats: {
              productCount: 4,
              averageRating: 4.8,
              reviewCount: 25,
              soldCount: 40,
            },
            ratingBreakdown: { 1: 0, 2: 0, 3: 1, 4: 3, 5: 21 },
          },
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Vendor tidak ada, tidak aktif, atau belum VERIFIED',
      schema: {
        example: {
          statusCode: 404,
          error: 'Not Found',
          message: 'Toko tidak tersedia',
          code: 'STORE_UNAVAILABLE',
        },
      },
    }),
  );
}
