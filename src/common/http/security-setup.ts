import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { parseTrustProxy } from './trust-proxy';

export interface SecuritySetupOptions {
  // Swagger UI memakai inline script/style, jadi CSP helmet dimatikan HANYA saat Swagger aktif.
  swaggerEnabled: boolean;
  trustProxy?: string;
}

// Dipakai main.ts dan test: trust proxy (supaya req.ip benar di belakang proxy Next.js / load balancer)
// + header keamanan standar (helmet: nosniff, HSTS, frameguard, tanpa X-Powered-By, dst.).
export function configureSecurity(
  app: INestApplication,
  options: SecuritySetupOptions,
): void {
  const expressApp = app as NestExpressApplication;
  expressApp.set('trust proxy', parseTrustProxy(options.trustProxy));
  expressApp.disable('x-powered-by');
  app.use(
    helmet(options.swaggerEnabled ? { contentSecurityPolicy: false } : {}),
  );
}
