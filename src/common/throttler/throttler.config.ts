import { ExecutionContext } from '@nestjs/common';
import { ThrottlerModuleOptions } from '@nestjs/throttler';
import {
  STRICT_THROTTLE_KEY,
  STRICT_THROTTLE_NAME,
} from './strict-throttle.decorator';

export const DEFAULT_THROTTLE_LIMIT = 100;
export const DEFAULT_THROTTLE_TTL_MS = 60_000;

// Tracker route ketat = IP + email dari body (huruf kecil), sehingga satu IP (mis. proxy Next.js,
// kantor, NAT) tidak saling mengunci antar-akun, dan satu akun tidak bisa ditebak dari banyak IP
// tanpa terkena limit global per-IP.
export function strictTracker(req: Record<string, any>): string {
  const email = req?.body?.email;
  const normalizedEmail =
    typeof email === 'string' ? email.trim().toLowerCase().slice(0, 255) : '';
  return `${req?.ip ?? 'unknown'}|${normalizedEmail}`;
}

function isStrictRoute(context: ExecutionContext): boolean {
  return (
    Reflect.getMetadata(STRICT_THROTTLE_KEY, context.getHandler()) === true
  );
}

// Storage in-memory (default throttler) — cukup untuk satu instance. Bila backend dijalankan
// >1 instance, ganti storage ke Redis (mis. @nest-lab/throttler-storage-redis).
export function buildThrottlerOptions(): ThrottlerModuleOptions {
  return {
    errorMessage:
      'Terlalu banyak permintaan, silakan coba lagi beberapa saat lagi',
    throttlers: [
      {
        name: 'default',
        ttl: DEFAULT_THROTTLE_TTL_MS,
        limit: DEFAULT_THROTTLE_LIMIT,
      },
      {
        name: STRICT_THROTTLE_NAME,
        ttl: DEFAULT_THROTTLE_TTL_MS,
        limit: 10,
        getTracker: strictTracker,
        skipIf: (context) => !isStrictRoute(context),
      },
    ],
  };
}
