import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiQuery,
  ApiBody,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
} from '@nestjs/swagger';
import { WeddingTaskStatus } from '../wedding-task-status.enum';
import { WeddingTaskCategory } from '../wedding-task-category.enum';

const sampleWeddingTask = {
  id: '1',
  customer: {
    id: 1,
    fullName: 'John Doe',
  },
  order: null,
  title: 'Survey dan booking venue',
  category: WeddingTaskCategory.VENUE,
  guide: 'Bandingkan minimal 3 venue sebelum booking DP',
  daysBeforeEvent: 90,
  dueDate: '2027-03-20',
  customDue: false,
  important: true,
  status: WeddingTaskStatus.TODO,
  assignee: 'Saya',
  notes: null,
  externalVendor: null,
  sortOrder: 0,
  active: true,
  createdBy: null,
  createdAt: '2026-08-01T08:00:00.000Z',
  modifiedBy: null,
  modifiedAt: null,
  subtasks: [
    { id: '1', title: 'Survey 3 lokasi venue', done: false, sortOrder: 0 },
    { id: '2', title: 'Booking DP venue terpilih', done: false, sortOrder: 1 },
  ],
};

const weddingTaskBodySchema = {
  type: 'object',
  required: ['title', 'category'],
  properties: {
    orderId: { type: 'integer', example: 1, nullable: true },
    title: { type: 'string', example: 'Survey dan booking venue' },
    category: {
      type: 'string',
      enum: Object.values(WeddingTaskCategory),
      example: WeddingTaskCategory.VENUE,
    },
    guide: {
      type: 'string',
      example: 'Bandingkan minimal 3 venue sebelum booking DP',
    },
    daysBeforeEvent: { type: 'integer', example: 90 },
    dueDate: { type: 'string', example: '2027-03-20' },
    customDue: { type: 'boolean', example: false },
    important: { type: 'boolean', example: true },
    status: {
      type: 'string',
      enum: Object.values(WeddingTaskStatus),
      example: WeddingTaskStatus.TODO,
    },
    assignee: { type: 'string', example: 'Saya' },
    notes: { type: 'string' },
    externalVendor: { type: 'string', example: 'Kembang Kertas Florist' },
    sortOrder: { type: 'integer', example: 0 },
    subtasks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', example: 'Survey 3 lokasi venue' },
          done: { type: 'boolean', example: false },
        },
      },
    },
  },
};

export function ApiFindAllWeddingTask() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get All Wedding Task',
      description:
        'Mengembalikan daftar tugas checklist pernikahan milik customer yang login, dengan pagination.',
    }),
    ApiQuery({
      name: 'filter',
      required: false,
      type: String,
      description: 'Cari berdasarkan title, assignee, atau notes',
      example: '',
    }),
    ApiQuery({
      name: 'category',
      required: false,
      enum: WeddingTaskCategory,
      description: 'Filter berdasarkan kategori',
    }),
    ApiQuery({
      name: 'status',
      required: false,
      enum: WeddingTaskStatus,
      description: 'Filter berdasarkan status',
    }),
    ApiQuery({
      name: 'important',
      required: false,
      type: Boolean,
      description: 'Filter tugas penting',
    }),
    ApiQuery({
      name: 'overdue',
      required: false,
      type: Boolean,
      description: 'Filter tugas yang lewat tenggat & belum selesai',
    }),
    ApiQuery({
      name: 'sortBy',
      required: false,
      enum: ['due_asc', 'due_desc'],
      description: 'Urutkan berdasarkan tanggal jatuh tempo',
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
        'Berhasil mengambil semua data wedding task dengan pagination',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get All Wedding Task',
          data: {
            data: [sampleWeddingTask],
            total: 1,
            pageNumber: 1,
            pageSize: 10,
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

export function ApiFindOneWeddingTask() {
  return applyDecorators(
    ApiOperation({ summary: 'Get Wedding Task By Id' }),
    ApiOkResponse({
      description: 'Berhasil mengambil data wedding task berdasarkan id',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get Wedding Task By Id',
          data: sampleWeddingTask,
        },
      },
    }),
    ApiForbiddenResponse({
      description: 'Tugas ini bukan milik caller',
      schema: {
        example: {
          statusCode: 403,
          message: 'Anda tidak berhak mengakses tugas ini',
          error: 'Forbidden',
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Wedding task tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Wedding task not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiCreateWeddingTask() {
  return applyDecorators(
    ApiOperation({
      summary: 'Create Wedding Task',
      description:
        'Menambahkan tugas checklist pernikahan baru untuk customer yang login. orderId (opsional) harus berupa order milik sendiri.',
    }),
    ApiBody({ schema: weddingTaskBodySchema }),
    ApiCreatedResponse({
      description: 'Berhasil membuat wedding task baru',
      schema: {
        example: {
          statusCode: 201,
          message: 'Success Create Wedding Task',
          data: sampleWeddingTask,
        },
      },
    }),
    ApiNotFoundResponse({
      description:
        'Customer profile milik user yang login, atau order yang ditautkan, tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Order not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiUpdateWeddingTask() {
  return applyDecorators(
    ApiOperation({
      summary: 'Update Wedding Task',
      description:
        'Update sebagian field wedding task (termasuk toggle status cepat dari list dengan cuma kirim { status }). Kirim field subtasks untuk mengganti seluruh daftar subtask.',
    }),
    ApiBody({
      schema: {
        type: 'object',
        properties: weddingTaskBodySchema.properties,
      },
    }),
    ApiOkResponse({
      description: 'Berhasil mengupdate wedding task',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Update Wedding Task',
          data: {
            ...sampleWeddingTask,
            status: WeddingTaskStatus.COMPLETED,
            modifiedAt: '2026-08-02T09:00:00.000Z',
          },
        },
      },
    }),
    ApiForbiddenResponse({
      description: 'Tugas ini bukan milik caller',
      schema: {
        example: {
          statusCode: 403,
          message: 'Anda tidak berhak mengakses tugas ini',
          error: 'Forbidden',
        },
      },
    }),
    ApiNotFoundResponse({
      description:
        'Wedding task tidak ditemukan, atau order yang ditautkan tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Wedding task not found',
          error: 'Not Found',
        },
      },
    }),
  );
}

export function ApiDeleteWeddingTask() {
  return applyDecorators(
    ApiOperation({ summary: 'Delete Wedding Task' }),
    ApiNoContentResponse({
      description: 'Berhasil menghapus wedding task beserta subtasknya',
    }),
    ApiForbiddenResponse({
      description: 'Tugas ini bukan milik caller',
      schema: {
        example: {
          statusCode: 403,
          message: 'Anda tidak berhak mengakses tugas ini',
          error: 'Forbidden',
        },
      },
    }),
    ApiNotFoundResponse({
      description: 'Wedding task tidak ditemukan',
      schema: {
        example: {
          statusCode: 404,
          message: 'Wedding task not found',
          error: 'Not Found',
        },
      },
    }),
  );
}
