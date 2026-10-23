import { appBadRequest, AppErrorCode } from '../errors/app-error';

// Batas upload disamakan dengan validasi di frontend (5 MB) supaya pesan error konsisten
// baik saat FE menolak duluan maupun saat request langsung ke API.
export const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024;

export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const IMAGE_OR_PDF_MIME_TYPES = [...IMAGE_MIME_TYPES, 'application/pdf'];
export const PAYMENT_PROOF_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'application/pdf',
];

const MIME_LABELS: Record<string, string> = {
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
  'image/webp': 'WEBP',
  'application/pdf': 'PDF',
};

// Signature byte awal tiap format — mimetype dari client bisa dipalsukan, jadi isi file juga dicek.
const MAGIC_BYTES: Record<string, (buffer: Buffer) => boolean> = {
  'image/jpeg': (b) =>
    b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) =>
    b.length >= 8 &&
    b
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) =>
    b.length >= 12 &&
    b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WEBP',
  'application/pdf': (b) =>
    b.length >= 4 && b.toString('ascii', 0, 4) === '%PDF',
};

export interface UploadRule {
  allowedMimeTypes: string[];
  // Nama berkas untuk pesan error, mis. "Bukti pembayaran".
  label: string;
  maxSizeBytes?: number;
}

export function assertValidUpload(
  file: Express.Multer.File,
  rule: UploadRule,
): void {
  const maxSize = rule.maxSizeBytes ?? MAX_UPLOAD_SIZE_BYTES;
  if (file.size > maxSize) {
    throw appBadRequest(
      AppErrorCode.FILE_TOO_LARGE,
      `${rule.label} maksimal ${Math.round(maxSize / (1024 * 1024))} MB`,
    );
  }

  const formats = rule.allowedMimeTypes
    .map((type) => MIME_LABELS[type] ?? type)
    .join(', ');
  const matchesContent = MAGIC_BYTES[file.mimetype];
  if (
    !rule.allowedMimeTypes.includes(file.mimetype) ||
    !matchesContent ||
    !file.buffer ||
    !matchesContent(file.buffer)
  ) {
    throw appBadRequest(
      AppErrorCode.INVALID_FILE_TYPE,
      `${rule.label} harus berupa file ${formats} yang valid`,
    );
  }
}

export function assertValidUploads(
  files: Express.Multer.File[] | undefined,
  rule: UploadRule,
): void {
  for (const file of files ?? []) {
    assertValidUpload(file, rule);
  }
}
