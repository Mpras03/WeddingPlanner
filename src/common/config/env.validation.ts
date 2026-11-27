import { Logger } from '@nestjs/common';

// Key yang wajib ada di semua environment (aplikasi tidak bisa jalan tanpanya).
const REQUIRED_KEYS = [
  'DB_HOST',
  'DB_PORT',
  'DB_USERNAME',
  'DB_PASSWORD',
  'DB_DATABASE',
  'JWT_SECRET',
  'JWT_EXPIRES_IN',
  'CRYPTO_SECRET_KEY',
] as const;

// Key tambahan yang wajib di production (di luar production cukup peringatan).
const REQUIRED_IN_PRODUCTION_KEYS = [
  'RESEND_API_KEY',
  'MAIL_FROM_ADDRESS',
  'PASSWORD_ESCROW_PUBLIC_KEY',
] as const;

// Secret yang harus panjang & acak: <32 karakter = peringatan di dev, error di production.
const SECRET_KEYS = ['JWT_SECRET', 'CRYPTO_SECRET_KEY'] as const;
export const MIN_SECRET_LENGTH = 32;

export interface EnvValidationResult {
  errors: string[];
  warnings: string[];
}

// Hanya NAMA key yang pernah dilaporkan — nilai env (secret) tidak pernah ikut ditulis ke pesan/log.
export function checkEnv(config: Record<string, unknown>): EnvValidationResult {
  const isProduction = config.NODE_ENV === 'production';
  const errors: string[] = [];
  const warnings: string[] = [];
  const isBlank = (key: string) =>
    config[key] === undefined || String(config[key]).trim() === '';

  for (const key of REQUIRED_KEYS) {
    if (isBlank(key)) {
      errors.push(`Env ${key} wajib diisi`);
    }
  }

  for (const key of REQUIRED_IN_PRODUCTION_KEYS) {
    if (isBlank(key)) {
      (isProduction ? errors : warnings).push(
        `Env ${key} ${isProduction ? 'wajib diisi di production' : 'belum diisi'}`,
      );
    }
  }

  for (const key of SECRET_KEYS) {
    if (!isBlank(key) && String(config[key]).length < MIN_SECRET_LENGTH) {
      (isProduction ? errors : warnings).push(
        `Env ${key} terlalu pendek (minimal ${MIN_SECRET_LENGTH} karakter acak)`,
      );
    }
  }

  if (!isBlank('DB_PORT') && !Number.isInteger(Number(config.DB_PORT))) {
    errors.push('Env DB_PORT harus berupa angka');
  }

  return { errors, warnings };
}

// Dipakai ConfigModule.forRoot({ validate }).
export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const { errors, warnings } = checkEnv(config);
  const logger = new Logger('EnvValidation');

  for (const warning of warnings) {
    logger.warn(warning);
  }
  if (errors.length > 0) {
    throw new Error(
      `Konfigurasi environment tidak valid:\n- ${errors.join('\n- ')}`,
    );
  }
  return config;
}
