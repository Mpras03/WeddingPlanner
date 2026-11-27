import {
  CanActivate,
  ClassSerializerInterceptor,
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FindOperator } from 'typeorm';
import { generateKeyPairSync } from 'crypto';
import { ResponseInterceptor } from '../../src/common/response/interceptor/response.interceptor';

// ============================ ENV UNTUK TEST (tidak membaca .env, tidak menyentuh DB) ============================
export const TEST_JWT_SECRET = 'test-jwt-secret-0123456789-0123456789-abcdef';
export const TEST_CRYPTO_SECRET =
  'test-crypto-secret-0123456789-0123456789-abcdef';

// Keypair RSA sementara hanya di memori — private key dipakai test untuk membuktikan escrow bisa didekripsi.
export function createTestEscrowKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return {
    publicKeyPem: publicKey,
    privateKeyPem: privateKey,
    publicKeyBase64: Buffer.from(publicKey).toString('base64'),
  };
}

export function setupTestEnv(escrowPublicKeyBase64?: string) {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.CRYPTO_SECRET_KEY = TEST_CRYPTO_SECRET;
  process.env.OTP_EXPIRES_IN_MINUTES = '5';
  process.env.OTP_RESET_SESSION_MINUTES = '10';
  if (escrowPublicKeyBase64) {
    process.env.PASSWORD_ESCROW_PUBLIC_KEY = escrowPublicKeyBase64;
  }
}

// ============================ GUARD PALSU ============================
// user diambil dari header x-test-user-id (tanpa header -> 401 seperti JwtAuthGuard).
export class FakeJwtGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string>; user?: unknown }>();
    const userId = req.headers['x-test-user-id'];
    if (!userId) {
      return false;
    }
    req.user = { userId: Number(userId), jti: 'test-jti', exp: 9999999999 };
    return true;
  }
}

export const as = (userId: number) => ({ 'x-test-user-id': String(userId) });

// Sama seperti main.ts
export function applyAppDefaults(app: INestApplication) {
  app.useGlobalInterceptors(
    new ClassSerializerInterceptor(app.get(Reflector)),
    new ResponseInterceptor(app.get(Reflector)),
  );
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
}

// ============================ REPOSITORY IN-MEMORY (pengganti TypeORM, tanpa DB) ============================
function matchesValue(actual: unknown, expected: unknown): boolean {
  if (expected instanceof FindOperator) {
    switch (expected.type) {
      case 'lessThan':
        return (actual as number | Date) < (expected.value as number | Date);
      case 'moreThanOrEqual':
        return (actual as number | Date) >= (expected.value as number | Date);
      case 'isNull':
        return actual === null || actual === undefined;
      case 'not': {
        const child = expected.child;
        if (child) {
          return !matchesValue(actual, child);
        }
        return actual !== expected.value;
      }
      default:
        throw new Error(
          `FindOperator "${expected.type}" belum didukung fake repo`,
        );
    }
  }
  return actual === expected;
}

export function matchesWhere(
  row: Record<string, unknown>,
  where: Record<string, unknown> | undefined,
): boolean {
  if (!where) {
    return true;
  }
  return Object.entries(where).every(([key, expected]) =>
    matchesValue(row[key], expected),
  );
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

// Fake repository generik: findOne/find/count/update/save/create dengan semantik atomik per pemanggilan
// update(). Setiap pembacaan memberi "latensi DB" (setImmediate) supaya request paralel benar-benar
// berinterleaving — inilah yang membuka race condition pada kode yang tidak atomik.
export class InMemoryRepository<T extends Record<string, any>> {
  rows: T[] = [];
  private nextId = 1;

  // defaults meniru DEFAULT kolom di database (mis. attempt_count = 0, is_used = false)
  constructor(
    seed: T[] = [],
    private readonly defaults: Partial<T> = {},
  ) {
    this.rows = seed;
    this.nextId = seed.length + 1;
  }

  create = (partial: Partial<T>): T => ({ ...this.defaults, ...partial }) as T;

  save = async (entity: T): Promise<T> => {
    await tick();
    if (entity.id === undefined || entity.id === null) {
      (entity as Record<string, any>).id = this.nextId++;
      this.rows.push(entity);
    }
    return entity;
  };

  private filter(options?: { where?: Record<string, unknown> }): T[] {
    return this.rows.filter((row) => matchesWhere(row, options?.where));
  }

  findOne = async (options?: {
    where?: Record<string, unknown>;
    order?: Record<string, 'ASC' | 'DESC'>;
  }): Promise<T | null> => {
    await tick();
    const found = this.filter(options);
    if (options?.order) {
      const [[key, direction]] = Object.entries(options.order);
      found.sort((a, b) => {
        const left = Number(a[key] instanceof Date ? a[key].getTime() : a[key]);
        const right = Number(
          b[key] instanceof Date ? b[key].getTime() : b[key],
        );
        return direction === 'DESC' ? right - left : left - right;
      });
    }
    return found[0] ?? null;
  };

  find = async (options?: {
    where?: Record<string, unknown>;
  }): Promise<T[]> => {
    await tick();
    return this.filter(options);
  };

  count = async (options?: {
    where?: Record<string, unknown>;
  }): Promise<number> => {
    await tick();
    return this.filter(options).length;
  };

  // update atomik (satu pemanggilan = satu "statement SQL"): criteria id / objek, nilai boleh
  // fungsi (() => 'attempt_count + 1') yang di sini diartikan sebagai increment.
  update = async (
    criteria: number | string | Record<string, unknown>,
    patch: Record<string, unknown>,
  ): Promise<{ affected: number }> => {
    await tick();
    const where =
      typeof criteria === 'object'
        ? criteria
        : ({ id: criteria } as Record<string, unknown>);
    const targets = this.filter({ where });
    for (const row of targets) {
      for (const [key, value] of Object.entries(patch)) {
        if (typeof value === 'function') {
          (row as Record<string, any>)[key] = Number(row[key] ?? 0) + 1;
        } else {
          (row as Record<string, any>)[key] = value;
        }
      }
    }
    return { affected: targets.length };
  };
}
