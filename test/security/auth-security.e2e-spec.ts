import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  InMemoryRepository,
  TEST_JWT_SECRET,
  applyAppDefaults,
  createTestEscrowKeys,
  setupTestEnv,
} from './helpers';

const escrow = createTestEscrowKeys();
setupTestEnv(escrow.publicKeyBase64);

import { AuthController } from '../../src/modules/master/auth/auth.controller';
import { AuthService } from '../../src/modules/master/auth/auth.service';
import { CryptographyController } from '../../src/modules/master/cryptography/cryptography.controller';
import { CryptographyService } from '../../src/modules/master/cryptography/cryptography.service';
import { UsersService } from '../../src/modules/master/users/users.service';
import { User } from '../../src/modules/master/users/entities/user.entity';
import { OtpService } from '../../src/modules/master/auth/otp/otp.service';
import { Otp } from '../../src/modules/master/auth/entities/otp.entity';
import { MailService } from '../../src/modules/master/auth/mail/mail.service';
import { TokenRevocationService } from '../../src/modules/master/auth/token/token-revocation.service';
import { UserRole } from '../../src/modules/master/user-roles/entities/user-role.entity';
import { PasswordService } from '../../src/modules/master/cryptography/password.service';
import { PasswordResetTokenService } from '../../src/modules/master/auth/token/password-reset-token.service';

const PLAIN_PASSWORD = 'Passw0rd!x';

// bcrypt cost 12 sengaja lambat; beri ruang saat suite dijalankan paralel di mesin yang sibuk.
jest.setTimeout(60_000);

describe('Security — autentikasi, OTP, reset password (e2e, mocked)', () => {
  let app: INestApplication<App>;
  let cryptography: CryptographyService;
  let passwordService: PasswordService;
  let jwtService: JwtService;
  let users: InMemoryRepository<any>;
  let otps: InMemoryRepository<any>;
  const mailService = { sendOtpEmail: jest.fn() };

  const sentCodes = () =>
    mailService.sendOtpEmail.mock.calls.map((call) => call[1] as string);
  const lastCode = () => sentCodes()[sentCodes().length - 1];

  const makeUser = (overrides: Record<string, unknown> = {}) => ({
    id: 1,
    fullname: 'Jane',
    email: 'jane@example.com',
    phoneNumber: '0811',
    isEmailVerified: true,
    isPhoneVerified: false,
    active: true,
    deletedAt: null,
    passwordHash: cryptography.encrypt(PLAIN_PASSWORD), // format legacy (AES, tanpa timestamp) di DB
    ...overrides,
  });

  beforeEach(async () => {
    mailService.sendOtpEmail.mockReset();
    users = new InMemoryRepository<any>([]);
    otps = new InMemoryRepository<any>([], {
      attemptCount: 0,
      isUsed: false,
      verifiedAt: null,
      resendCount: 0,
    });

    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: TEST_JWT_SECRET,
          signOptions: { expiresIn: '1h' },
        }),
      ],
      controllers: [AuthController, CryptographyController],
      providers: [
        AuthService,
        UsersService,
        CryptographyService,
        OtpService,
        PasswordService,
        PasswordResetTokenService,
        { provide: MailService, useValue: mailService },
        { provide: ConfigService, useValue: new ConfigService({}) },
        { provide: getRepositoryToken(User), useValue: users },
        { provide: getRepositoryToken(Otp), useValue: otps },
        {
          provide: getRepositoryToken(UserRole),
          useValue: { find: jest.fn().mockResolvedValue([]) },
        },
        {
          provide: TokenRevocationService,
          useValue: { revoke: jest.fn(), isRevoked: jest.fn() },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    applyAppDefaults(app);
    await app.init();
    cryptography = moduleRef.get(CryptographyService);
    passwordService = moduleRef.get(PasswordService);
    jwtService = moduleRef.get(JwtService);
    users.rows.push(makeUser());
  });

  afterEach(async () => {
    await app.close();
  });

  const login = (password: string, email = 'jane@example.com') =>
    request(app.getHttpServer()).post('/auth/login').send({ email, password });

  // ============================ C1 ============================
  describe('C1 — endpoint decrypt & replay hash database', () => {
    it('POST /cryptography/decrypt tidak boleh ada (404)', async () => {
      const cipherText = passwordService.encryptTransport('rahasia');
      await request(app.getHttpServer())
        .post('/cryptography/decrypt')
        .send({ cipherText })
        .expect(404);
    });

    it('POST /cryptography/encrypt tetap ada untuk alur login/register FE', async () => {
      const response = await request(app.getHttpServer())
        .post('/cryptography/encrypt')
        .send({ plainText: PLAIN_PASSWORD })
        .expect(200);
      expect(response.body.data.cipherText).toContain(':');
    });

    it('login benar meng-upgrade hash lama (AES) menjadi bcrypt + escrow RSA', async () => {
      const legacyHash = users.rows[0].passwordHash;
      await login(passwordService.encryptTransport(PLAIN_PASSWORD)).expect(200);

      const stored = users.rows[0];
      expect(stored.passwordHash).not.toBe(legacyHash);
      expect(stored.passwordHash.startsWith('$2')).toBe(true);
      expect(await bcrypt.compare(PLAIN_PASSWORD, stored.passwordHash)).toBe(
        true,
      );
      expect(typeof stored.passwordEncrypted).toBe('string');
    });

    it('ciphertext transport yang kedaluwarsa ditolak (replay lama mati)', async () => {
      const stale = cryptography.encrypt(
        `v1:${Date.now() - 11 * 60 * 1000}:${PLAIN_PASSWORD}`,
      );
      await login(stale).expect(401);
    });

    it('nilai password_hash dari database tidak bisa dipakai login ulang (replay mati setelah upgrade)', async () => {
      const dbValueBeforeUpgrade = users.rows[0].passwordHash;
      await login(passwordService.encryptTransport(PLAIN_PASSWORD)).expect(200);

      // Penyerang yang membaca DB (sebelum upgrade) mencoba memakai nilai itu sebagai password.
      await login(dbValueBeforeUpgrade).expect(401);
      // dan hash bcrypt yang sekarang tersimpan juga tidak bisa dipakai sebagai password
      await login(users.rows[0].passwordHash).expect(401);
    });

    it('password salah -> 401 generik', async () => {
      const response = await login(
        passwordService.encryptTransport('Salah123!'),
      ).expect(401);
      expect(response.body.message).toBe('Email atau password salah');
    });
  });

  // ============================ H2 ============================
  describe('H2 — login menolak akun nonaktif / belum terverifikasi', () => {
    it('akun nonaktif -> 401 ACCOUNT_INACTIVE', async () => {
      users.rows[0].active = false;
      const response = await login(
        passwordService.encryptTransport(PLAIN_PASSWORD),
      ).expect(401);
      expect(response.body.code).toBe('ACCOUNT_INACTIVE');
    });

    it('akun terhapus (deletedAt) -> 401 ACCOUNT_INACTIVE', async () => {
      users.rows[0].deletedAt = new Date();
      const response = await login(
        passwordService.encryptTransport(PLAIN_PASSWORD),
      ).expect(401);
      expect(response.body.code).toBe('ACCOUNT_INACTIVE');
    });

    it('email belum diverifikasi (password benar) -> 403 EMAIL_NOT_VERIFIED', async () => {
      users.rows[0].isEmailVerified = false;
      const response = await login(
        passwordService.encryptTransport(PLAIN_PASSWORD),
      ).expect(403);
      expect(response.body.code).toBe('EMAIL_NOT_VERIFIED');
    });

    it('email belum diverifikasi + password salah -> tetap 401 generik (bukan oracle)', async () => {
      users.rows[0].isEmailVerified = false;
      const response = await login(
        passwordService.encryptTransport('Salah123!'),
      ).expect(401);
      expect(response.body.code).toBeUndefined();
      expect(response.body.message).toBe('Email atau password salah');
    });
  });

  // ============================ C2 / M7 ============================
  describe('C2 — brute force OTP', () => {
    const requestOtp = (purpose: string, email = 'jane@example.com') =>
      request(app.getHttpServer())
        .post('/auth/resend-otp')
        .send({ email, purpose });

    const verify = (otpCode: string, purpose = 'register') =>
      request(app.getHttpServer())
        .post('/auth/verify-otp')
        .send({ email: 'jane@example.com', otpCode, purpose });

    it('tebakan OTP paralel tidak melebihi 5 percobaan', async () => {
      users.rows[0].isEmailVerified = false;
      await requestOtp('register').expect(200);
      const wrongCode = lastCode() === '000000' ? '111111' : '000000';

      const responses = await Promise.all(
        Array.from({ length: 30 }, () => verify(wrongCode)),
      );
      const evaluatedGuesses = responses.filter(
        (response) => response.body.message === 'Kode OTP salah',
      ).length;
      expect(evaluatedGuesses).toBeLessThanOrEqual(5);

      // setelah batas habis, kode yang benar pun ditolak
      await verify(lastCode()).expect(400);
      expect(users.rows[0].isEmailVerified).toBe(false);
    });

    it('kode OTP tidak disimpan plaintext di database', async () => {
      await requestOtp('forgot_password').expect(200);
      expect(otps.rows[0].otpCode).not.toBe(lastCode());
    });

    it('resend OTP kedua dalam 60 detik ditolak 429 OTP_COOLDOWN', async () => {
      await requestOtp('forgot_password').expect(200);
      const response = await requestOtp('forgot_password').expect(429);
      expect(response.body.code).toBe('OTP_COOLDOWN');
      expect(mailService.sendOtpEmail).toHaveBeenCalledTimes(1);
    });

    it('lebih dari 5 kiriman dalam 1 jam ditolak 429 OTP_QUOTA_EXCEEDED', async () => {
      for (let i = 0; i < 5; i += 1) {
        await requestOtp('forgot_password').expect(200);
        // lewati cooldown dengan memundurkan waktu kirim, tetap di dalam jendela 1 jam
        for (const row of otps.rows) {
          row.lastSentAt = new Date(Date.now() - 120 * 1000);
          row.createdAt = new Date(Date.now() - 120 * 1000);
        }
      }
      const response = await requestOtp('forgot_password').expect(429);
      expect(response.body.code).toBe('OTP_QUOTA_EXCEEDED');
      expect(mailService.sendOtpEmail).toHaveBeenCalledTimes(5);
    });
  });

  describe('M7 — user enumeration', () => {
    it('resend-otp untuk email yang tidak terdaftar membalas sukses generik', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/resend-otp')
        .send({ email: 'ghost@example.com', purpose: 'register' })
        .expect(200);
      expect(response.body.data.sent).toBe(true);
      expect(mailService.sendOtpEmail).not.toHaveBeenCalled();
    });

    it('forgot-password untuk email yang tidak terdaftar membalas sukses generik', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: 'ghost@example.com' })
        .expect(200);
      expect(response.body.data.sent).toBe(true);
      expect(mailService.sendOtpEmail).not.toHaveBeenCalled();
    });
  });

  // ============================ M8 ============================
  describe('M8 — change-password terikat ke peminta lewat resetToken', () => {
    const newPasswordCipher = () =>
      passwordService.encryptTransport('Baru12345!');

    const changePassword = (body: Record<string, unknown>) =>
      request(app.getHttpServer()).post('/auth/change-password').send(body);

    const completeForgotFlow = async () => {
      await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: 'jane@example.com' })
        .expect(200);
      const response = await request(app.getHttpServer())
        .post('/auth/verify-otp')
        .send({
          email: 'jane@example.com',
          otpCode: lastCode(),
          purpose: 'forgot_password',
        })
        .expect(200);
      return response.body.data as { resetToken?: string };
    };

    it('verify-otp forgot_password mengembalikan resetToken', async () => {
      const data = await completeForgotFlow();
      expect(typeof data.resetToken).toBe('string');
    });

    it('change-password hanya dengan email (tanpa resetToken) ditolak', async () => {
      await completeForgotFlow();
      const response = await changePassword({
        email: 'jane@example.com',
        newPassword: newPasswordCipher(),
        confirmNewPassword: newPasswordCipher(),
      });
      expect(response.status).toBe(400);
      expect(users.rows[0].passwordHash).not.toContain('$2');
      expect(cryptography.decrypt(users.rows[0].passwordHash)).toBe(
        PLAIN_PASSWORD,
      );
    });

    it('access token biasa tidak bisa dipakai sebagai resetToken', async () => {
      await completeForgotFlow();
      const accessToken = await jwtService.signAsync({ sub: 1, otpId: 1 });
      const response = await changePassword({
        resetToken: accessToken,
        newPassword: newPasswordCipher(),
        confirmNewPassword: newPasswordCipher(),
      });
      expect([400, 401]).toContain(response.status);
      expect(response.body.code).toBe('RESET_TOKEN_INVALID');
    });

    it('resetToken tidak bisa divalidasi sebagai access token (secret berbeda)', async () => {
      const { resetToken } = await completeForgotFlow();
      expect(() =>
        jwtService.verify(resetToken as string, { secret: TEST_JWT_SECRET }),
      ).toThrow();
    });

    it('resetToken valid mengganti password sekali pakai (bcrypt + escrow), pemakaian kedua ditolak', async () => {
      const { resetToken } = await completeForgotFlow();
      await changePassword({
        resetToken,
        newPassword: newPasswordCipher(),
        confirmNewPassword: newPasswordCipher(),
      }).expect(200);

      const stored = users.rows[0];
      expect(await bcrypt.compare('Baru12345!', stored.passwordHash)).toBe(
        true,
      );
      expect(typeof stored.passwordEncrypted).toBe('string');
      expect(stored.passwordChangedAt).toBeInstanceOf(Date);

      const second = await changePassword({
        resetToken,
        newPassword: passwordService.encryptTransport('Lain12345!'),
        confirmNewPassword: passwordService.encryptTransport('Lain12345!'),
      });
      expect(second.status).toBeGreaterThanOrEqual(400);
      expect(
        await bcrypt.compare('Baru12345!', users.rows[0].passwordHash),
      ).toBe(true);
    });
  });
});
