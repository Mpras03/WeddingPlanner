import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiBody,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
} from '@nestjs/swagger';
import { VendorProductStatus } from '../vendor-product-status.enum';

const sampleVendorProduct = {
  id: '1',
  vendor: {
    id: 3,
    businessName: 'Kencana Wedding Organizer',
  },
  category: 'Catering',
  name: 'Paket Catering Premium 500 Pax',
  description: 'Paket catering lengkap dengan live cooking station',
  price: 250000000,
  minimumDp: 50000000,
  duration: '8 jam',
  guestCapacity: 500,
  maxOrdersPerDay: 1,
  serviceArea: 'Jabodetabek',
  terms: 'Pembayaran DP 50% saat booking, pelunasan H-7 sebelum acara',
  status: VendorProductStatus.DRAFT,
  active: true,
  createdBy: null,
  createdAt: '2026-08-01T08:00:00.000Z',
  modifiedBy: null,
  modifiedAt: null,
};

const sampleAggregatedVendorProduct = {
  ...sampleVendorProduct,
  // Cuma id attachment yang dikirim — file aslinya di-load dari frontend lewat GET /attachments/:id/file (blob).
  imageAttachmentIds: ['20', '21'],
  // averageRating & reviewCount cuma dihitung dari ulasan yang active=true.
  // soldCount dihitung dari order berstatus COMPLETED untuk produk ini.
  averageRating: 4.75,
  reviewCount: 8,
  soldCount: 12,
};

const vendorProductBodySchema = {
  type: 'object',
  required: ['vendorId', 'name', 'price', 'status'],
  properties: {
    vendorId: { type: 'integer', example: 1 },
    category: { type: 'string', example: 'Catering' },
    name: { type: 'string', example: 'Paket Catering Premium 500 Pax' },
    description: {
      type: 'string',
      example: 'Paket catering lengkap dengan live cooking station',
    },
    price: { type: 'integer', example: 250000000 },
    minimumDp: { type: 'integer', example: 50000000 },
    duration: { type: 'string', example: '8 jam' },
    guestCapacity: { type: 'integer', example: 500 },
    maxOrdersPerDay: {
      type: 'integer',
      example: 1,
      description: 'Kapasitas pesanan per tanggal acara (default 1)',
    },
    serviceArea: { type: 'string', example: 'Jabodetabek' },
    terms: {
      type: 'string',
      example: 'Pembayaran DP 50% saat booking, pelunasan H-7 sebelum acara',
    },
    status: {
      type: 'string',
      enum: Object.values(VendorProductStatus),
      example: VendorProductStatus.DRAFT,
    },
    active: { type: 'boolean', example: true },
    images: {
      type: 'array',
      items: { type: 'string', format: 'binary' },
      description:
        'File gambar produk (bisa lebih dari satu, menggantikan semua gambar lama bila diisi)',
    },
  },
};

// Sama seperti vendorProductBodySchema, tapi tanpa vendorId (produk sudah diidentifikasi lewat :id).
const updateVendorProductBodyProperties = Object.fromEntries(
  Object.entries(vendorProductBodySchema.properties).filter(
    ([key]) => key !== 'vendorId',
  ),
);

export function ApiFindAllVendorProduct() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get All Vendor Product (+ filter & sorting marketplace)',
      description:
        'Query param lengkap ada di skema di bawah (filter, vendorId, status, category, location, minPrice, maxPrice, minCapacity, sortBy, marketplace, pageNumber, pageSize). Halaman Marketplace sebaiknya selalu mengirim marketplace=true supaya hanya produk ACTIVE milik vendor aktif & VERIFIED yang tampil. Semua filter & sorting dijalankan di server sehingga total/pagination akurat.',
    }),
    ApiOkResponse({
      description:
        'Berhasil mengambil semua data vendor product dengan pagination',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get All Vendor Product',
          data: {
            data: [sampleAggregatedVendorProduct],
            total: 1,
            pageNumber: 1,
            pageSize: 10,
          },
        },
      },
    }),
  );
}

export function ApiGetVendorProductFilterOptions() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get Opsi Filter Marketplace',
      description:
        'Daftar lokasi (area layanan unik), rentang harga, kapasitas tamu maksimum, dan opsi sortBy — dihitung dari produk yang tampil di marketplace. Opsi kategori tetap dari master parameter.',
    }),
    ApiOkResponse({
      description: 'Berhasil mengambil opsi filter',
      schema: {
        example: {
          status: true,
          message: 'Success Get Vendor Product Filter Options',
          data: {
            locations: ['Bandung', 'Jabodetabek', 'Surabaya'],
            priceRange: { min: 5000000, max: 350000000 },
            maxCapacity: 1500,
            sortOptions: [
              'newest',
              'price_asc',
              'price_desc',
              'rating',
              'popular',
            ],
          },
        },
      },
    }),
  );
}

export function ApiCheckVendorProductAvailability() {
  return applyDecorators(
    ApiOperation({
      summary: 'Cek Ketersediaan Vendor di Tanggal Acara',
      description:
        'Dipakai di halaman checkout setelah customer memilih tanggal. Tanggal penuh bila jumlah order aktif produk ini di tanggal tsb ≥ maxOrdersPerDay. Order PENDING_PAYMENT hanya menahan tanggal selama 24 jam sejak checkout, kecuali bukti transfernya sedang menunggu verifikasi. reason: null | DATE_FULL | PAST_DATE | PRODUCT_UNAVAILABLE.',
    }),
    ApiOkResponse({
      description: 'Hasil cek ketersediaan',
      schema: {
        example: {
          status: true,
          message: 'Success Check Vendor Product Availability',
          data: {
            vendorProductId: '1',
            eventDate: '2026-12-20',
            available: false,
            capacity: 1,
            bookedCount: 1,
            remaining: 0,
            reason: 'DATE_FULL',
            message: 'Tanggal sudah penuh',
          },
        },
      },
    }),
    ApiBadRequestResponse({
      description: 'eventDate kosong / format bukan YYYY-MM-DD',
    }),
    ApiNotFoundResponse({ description: 'Vendor product tidak ditemukan' }),
  );
}

export function ApiFindOneVendorProduct() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get Vendor Product By Id',
      description:
        'Mengembalikan vendor product beserta imageAttachmentIds. Attachment hanya dikirim sebagai id — file aslinya di-load terpisah lewat GET /attachments/:id/file (blob).',
    }),
    ApiOkResponse({
      description: 'Berhasil mengambil data vendor product berdasarkan id',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get Vendor Product By Id',
          data: sampleAggregatedVendorProduct,
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Vendor product tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Vendor product not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiCreateVendorProduct() {
  return applyDecorators(
    ApiOperation({ summary: 'Create Vendor Product' }),
    ApiBody({ schema: vendorProductBodySchema }),
    ApiCreatedResponse({
      description: 'Berhasil membuat vendor product baru',
      schema: {
        example: {
          statusCode: 201,
          message: 'Success Create Vendor Product',
          data: sampleAggregatedVendorProduct,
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

export function ApiUpdateVendorProduct() {
  return applyDecorators(
    ApiOperation({
      summary: 'Update Vendor Product',
      description:
        'Update data vendor product — kirim images untuk mengganti semua gambar produk yang lama sekaligus.',
    }),
    ApiBody({
      schema: {
        type: 'object',
        properties: updateVendorProductBodyProperties,
      },
    }),
    ApiOkResponse({
      description: 'Berhasil mengupdate vendor product',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Update Vendor Product',
          data: {
            ...sampleAggregatedVendorProduct,
            name: 'Paket Catering Premium 500 Pax (Updated)',
            modifiedAt: '2026-08-01T11:00:00.000Z',
          },
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Vendor product tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Vendor product not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiDeleteVendorProduct() {
  return applyDecorators(
    ApiOperation({ summary: 'Delete Vendor Product' }),
    ApiForbiddenResponse({
      description:
        'Bukan pemilik produk (vendor) atau admin — code FORBIDDEN_RESOURCE',
    }),
    ApiNoContentResponse({ description: 'Berhasil menghapus vendor product' }),
    ApiNotFoundResponse({
      description: 'Vendor product tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Vendor product not found',
          error: 'Not Found',
        },
      },
    }),
  );
}
