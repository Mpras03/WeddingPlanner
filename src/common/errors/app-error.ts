import { HttpException, HttpStatus } from '@nestjs/common';

// Kode error yang stabil untuk frontend — FE cukup switch berdasarkan `code`, tidak perlu
// mencocokkan teks `message` (yang bisa berubah/diterjemahkan).
export enum AppErrorCode {
  FORBIDDEN_RESOURCE = 'FORBIDDEN_RESOURCE',
  ADMIN_ONLY = 'ADMIN_ONLY',
  DATE_FULL = 'DATE_FULL',
  PAST_DATE = 'PAST_DATE',
  PRODUCT_UNAVAILABLE = 'PRODUCT_UNAVAILABLE',
  DUPLICATE_ORDER = 'DUPLICATE_ORDER',
  ORDER_ALREADY_PROCESSED = 'ORDER_ALREADY_PROCESSED',
  PAYMENT_ALREADY_PROCESSED = 'PAYMENT_ALREADY_PROCESSED',
  INVALID_STATUS_TRANSITION = 'INVALID_STATUS_TRANSITION',
  DUPLICATE_REVIEW = 'DUPLICATE_REVIEW',
  ORDER_CLOSED = 'ORDER_CLOSED',
  STORE_UNAVAILABLE = 'STORE_UNAVAILABLE',
  INVALID_FILE_TYPE = 'INVALID_FILE_TYPE',
  FILE_TOO_LARGE = 'FILE_TOO_LARGE',
  PAYMENT_IN_REVIEW = 'PAYMENT_IN_REVIEW',
  TERMS_NOT_AVAILABLE = 'TERMS_NOT_AVAILABLE',
  TERMS_OUTDATED = 'TERMS_OUTDATED',
  TERMS_INVALID = 'TERMS_INVALID',
  DUPLICATE_TERMS_VERSION = 'DUPLICATE_TERMS_VERSION',
  ACCOUNT_INACTIVE = 'ACCOUNT_INACTIVE',
  EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED',
  OTP_COOLDOWN = 'OTP_COOLDOWN',
  OTP_QUOTA_EXCEEDED = 'OTP_QUOTA_EXCEEDED',
  RESET_TOKEN_INVALID = 'RESET_TOKEN_INVALID',
}

const ERROR_NAMES: Partial<Record<HttpStatus, string>> = {
  [HttpStatus.BAD_REQUEST]: 'Bad Request',
  [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
  [HttpStatus.FORBIDDEN]: 'Forbidden',
  [HttpStatus.NOT_FOUND]: 'Not Found',
  [HttpStatus.CONFLICT]: 'Conflict',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Too Many Requests',
};

// Body tetap mengikuti format default Nest ({ statusCode, error, message }) supaya kompatibel
// dengan penanganan error FE yang sudah ada, hanya ditambah field `code`.
export class AppException extends HttpException {
  constructor(status: HttpStatus, code: AppErrorCode, message: string) {
    super(
      {
        statusCode: status,
        error: ERROR_NAMES[status] ?? 'Error',
        message,
        code,
      },
      status,
    );
  }
}

export const appForbidden = (
  message = 'Anda tidak berhak mengakses data ini',
  code: AppErrorCode = AppErrorCode.FORBIDDEN_RESOURCE,
) => new AppException(HttpStatus.FORBIDDEN, code, message);

export const appConflict = (code: AppErrorCode, message: string) =>
  new AppException(HttpStatus.CONFLICT, code, message);

export const appBadRequest = (code: AppErrorCode, message: string) =>
  new AppException(HttpStatus.BAD_REQUEST, code, message);

export const appUnauthorized = (code: AppErrorCode, message: string) =>
  new AppException(HttpStatus.UNAUTHORIZED, code, message);

export const appTooManyRequests = (code: AppErrorCode, message: string) =>
  new AppException(HttpStatus.TOO_MANY_REQUESTS, code, message);

export const appNotFound = (code: AppErrorCode, message: string) =>
  new AppException(HttpStatus.NOT_FOUND, code, message);
