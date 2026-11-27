import { Controller, Get, INestApplication, Req } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { AuthController } from '../../src/modules/master/auth/auth.controller';
import { AuthService } from '../../src/modules/master/auth/auth.service';
import { CryptographyController } from '../../src/modules/master/cryptography/cryptography.controller';
import { PasswordService } from '../../src/modules/master/cryptography/password.service';
import { buildThrottlerOptions } from '../../src/common/throttler/throttler.config';
import { configureSecurity } from '../../src/common/http/security-setup';
import { getRequestMeta } from '../../src/modules/master/terms/request-meta';
import { applyAppDefaults, setupTestEnv } from './helpers';

setupTestEnv();

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return { pong: true };
  }

  @Get('ip')
  ip(@Req() request: any) {
    return getRequestMeta(request);
  }
}

async function buildApp(
  trustProxy: string | undefined,
): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot(buildThrottlerOptions())],
    controllers: [AuthController, CryptographyController, PingController],
    providers: [
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      {
        provide: AuthService,
        useValue: {
          login: jest.fn().mockResolvedValue({ access_token: 'x' }),
          resendOtp: jest.fn().mockResolvedValue({ sent: true }),
        },
      },
      {
        provide: PasswordService,
        useValue: { encryptTransport: jest.fn().mockReturnValue('iv:cipher') },
      },
    ],
  }).compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureSecurity(app, { swaggerEnabled: false, trustProxy });
  applyAppDefaults(app);
  await app.init();
  return app;
}

describe('M1 — rate limiting', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    app = await buildApp('loopback');
  });

  afterEach(async () => {
    await app.close();
  });

  const login = (email: string, ip = '203.0.113.10') =>
    request(app.getHttpServer())
      .post('/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password: 'x' });

  it('login: percobaan ke-11 dalam semenit untuk (IP + email) yang sama ditolak 429', async () => {
    for (let i = 0; i < 10; i += 1) {
      await login('jane@example.com').expect(200);
    }
    const blocked = await login('jane@example.com').expect(429);
    expect(blocked.body.message).toContain('Terlalu banyak permintaan');
  });

  it('tracker memakai email huruf kecil: variasi huruf besar tidak menghindari limit', async () => {
    for (let i = 0; i < 10; i += 1) {
      await login('jane@example.com').expect(200);
    }
    await login('JANE@Example.com').expect(429);
  });

  it('akun lain dari IP yang sama tidak ikut terkunci', async () => {
    for (let i = 0; i < 10; i += 1) {
      await login('jane@example.com').expect(200);
    }
    await login('jane@example.com').expect(429);
    await login('budi@example.com').expect(200);
  });

  it('resend-otp: maksimal 5 permintaan per 10 menit per (IP + email)', async () => {
    const resend = () =>
      request(app.getHttpServer())
        .post('/auth/resend-otp')
        .set('X-Forwarded-For', '203.0.113.11')
        .send({ email: 'jane@example.com', purpose: 'register' });
    for (let i = 0; i < 5; i += 1) {
      await resend().expect(200);
    }
    await resend().expect(429);
  });

  it('cryptography/encrypt dibatasi 30 per menit per IP', async () => {
    const encrypt = () =>
      request(app.getHttpServer())
        .post('/cryptography/encrypt')
        .set('X-Forwarded-For', '203.0.113.12')
        .send({ plainText: 'rahasia' });
    for (let i = 0; i < 30; i += 1) {
      await encrypt().expect(200);
    }
    await encrypt().expect(429);
  });

  it('limit global per-IP: request ke-101 dalam semenit ditolak 429', async () => {
    for (let i = 0; i < 100; i += 1) {
      await request(app.getHttpServer())
        .get('/ping')
        .set('X-Forwarded-For', '203.0.113.13')
        .expect(200);
    }
    await request(app.getHttpServer())
      .get('/ping')
      .set('X-Forwarded-For', '203.0.113.13')
      .expect(429);
    // IP lain tidak terpengaruh
    await request(app.getHttpServer())
      .get('/ping')
      .set('X-Forwarded-For', '203.0.113.14')
      .expect(200);
  }, 30_000);
});

describe('L2 — IP klien & trust proxy', () => {
  it('trust proxy loopback: X-Forwarded-For dari proxy lokal dipakai sebagai IP klien', async () => {
    const app = await buildApp('loopback');
    const response = await request(app.getHttpServer())
      .get('/ping/ip')
      .set('X-Forwarded-For', '198.51.100.7')
      .expect(200);
    expect(response.body.data.ipAddress).toBe('198.51.100.7');
    await app.close();
  });

  it('trust proxy dimatikan: X-Forwarded-For palsu diabaikan (IP asal koneksi dipakai)', async () => {
    const app = await buildApp('false');
    const response = await request(app.getHttpServer())
      .get('/ping/ip')
      .set('X-Forwarded-For', '198.51.100.7')
      .expect(200);
    expect(response.body.data.ipAddress).not.toBe('198.51.100.7');
    await app.close();
  });

  it('trust proxy loopback: koneksi dari proxy tak tepercaya tidak bisa memalsukan IP (hop terakhir tepercaya saja)', async () => {
    const app = await buildApp('loopback');
    const response = await request(app.getHttpServer())
      .get('/ping/ip')
      .set('X-Forwarded-For', '1.1.1.1, 198.51.100.7')
      .expect(200);
    // Express membaca XFF dari kanan: entri terakhir (198.51.100.7) adalah yang dilihat proxy tepercaya,
    // entri palsu di kiri tidak dipakai.
    expect(response.body.data.ipAddress).toBe('198.51.100.7');
    await app.close();
  });
});

describe('M3 — header keamanan', () => {
  it('helmet: nosniff aktif dan X-Powered-By dihapus', async () => {
    const app = await buildApp('loopback');
    const response = await request(app.getHttpServer())
      .get('/ping')
      .expect(200);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['strict-transport-security']).toBeDefined();
    expect(response.headers['content-security-policy']).toBeDefined();
    await app.close();
  });

  it('CSP dimatikan hanya saat Swagger aktif', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PingController],
    }).compile();
    const app = moduleRef.createNestApplication<INestApplication<App>>();
    configureSecurity(app, { swaggerEnabled: true, trustProxy: 'loopback' });
    await app.init();
    const response = await request(app.getHttpServer())
      .get('/ping')
      .expect(200);
    expect(response.headers['content-security-policy']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    await app.close();
  });
});
