import { ConfigService } from '@nestjs/config';
import { IsNull, LessThan, Not } from 'typeorm';
import { OtpService, MAX_ATTEMPT_COUNT } from './otp.service';
import { OtpPurpose } from './otp-purpose.enum';

const JWT_SECRET = 'unit-test-jwt-secret-0123456789-0123456789';

function build() {
  const user: any = {
    id: 1,
    email: 'jane@example.com',
    isEmailVerified: false,
  };
  const otpRepository = {
    findOne: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
    create: jest.fn((value: any) => ({ ...value })),
    save: jest.fn((value: any) => Promise.resolve({ id: 5, ...value })),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const mailService = { sendOtpEmail: jest.fn().mockResolvedValue(undefined) };
  const usersService = {
    findByEmail: jest.fn().mockResolvedValue(user),
    markEmailVerified: jest.fn(),
  };
  const config = new ConfigService({ JWT_SECRET, OTP_EXPIRES_IN_MINUTES: 5 });
  const service = new OtpService(
    otpRepository as any,
    mailService as any,
    config,
    usersService as any,
  );
  return { service, user, otpRepository, mailService, usersService };
}

// Membuat baris OTP lewat jalur resmi (generate) supaya digest-nya valid.
async function issueOtp(
  ctx: ReturnType<typeof build>,
  purpose = OtpPurpose.REGISTER,
) {
  ctx.otpRepository.findOne.mockResolvedValueOnce(null);
  await ctx.service.sendOtp(1, ctx.user.email, purpose);
  const stored = ctx.otpRepository.save.mock.calls[0][0];
  const code = ctx.mailService.sendOtpEmail.mock.calls[0][1] as string;
  ctx.otpRepository.save.mockClear();
  ctx.mailService.sendOtpEmail.mockClear();
  return {
    code,
    row: {
      id: 5,
      attemptCount: 0,
      isUsed: false,
      expiredAt: new Date(Date.now() + 60_000),
      ...stored,
    },
  };
}

describe('OtpService', () => {
  it('L1: hanya digest HMAC yang disimpan, kode asli hanya dikirim lewat email', async () => {
    const ctx = build();
    const { code, row } = await issueOtp(ctx);
    expect(row.otpCode).toMatch(/^[0-9a-f]{64}$/);
    expect(row.otpCode).not.toContain(code);
    expect(code).toMatch(/^\d{6}$/);
  });

  it('digest terikat ke user & purpose (kode sama, purpose lain -> digest beda)', async () => {
    const first = build();
    const second = build();
    const a = await issueOtp(first, OtpPurpose.REGISTER);
    const b = await issueOtp(second, OtpPurpose.FORGOT_PASSWORD);
    expect(a.row.otpCode).not.toBe(b.row.otpCode);
  });

  describe('verifyOtp', () => {
    it('C2: setiap tebakan menghabiskan jatah secara atomik SEBELUM kode dibandingkan', async () => {
      const ctx = build();
      const { row } = await issueOtp(ctx);
      ctx.otpRepository.findOne.mockResolvedValue(row);

      await expect(
        ctx.service.verifyOtp(
          'jane@example.com',
          '000000',
          OtpPurpose.REGISTER,
        ),
      ).rejects.toThrow('Kode OTP salah');

      const [criteria, patch] = ctx.otpRepository.update.mock.calls[0];
      expect(criteria).toEqual({
        id: 5,
        attemptCount: LessThan(MAX_ATTEMPT_COUNT),
        isUsed: false,
      });
      expect(typeof patch.attemptCount).toBe('function');
      expect(patch.attemptCount()).toBe('attempt_count + 1');
    });

    it('C2: jatah habis (affected = 0) -> ditolak walau kode benar', async () => {
      const ctx = build();
      const { code, row } = await issueOtp(ctx);
      ctx.otpRepository.findOne.mockResolvedValue(row);
      ctx.otpRepository.update.mockResolvedValueOnce({ affected: 0 });

      await expect(
        ctx.service.verifyOtp('jane@example.com', code, OtpPurpose.REGISTER),
      ).rejects.toThrow('Terlalu banyak percobaan');
      expect(ctx.usersService.markEmailVerified).not.toHaveBeenCalled();
    });

    it('baris yang sudah mencapai batas ditolak tanpa query tambahan', async () => {
      const ctx = build();
      const { row } = await issueOtp(ctx);
      ctx.otpRepository.findOne.mockResolvedValue({
        ...row,
        attemptCount: MAX_ATTEMPT_COUNT,
      });
      await expect(
        ctx.service.verifyOtp(
          'jane@example.com',
          '000000',
          OtpPurpose.REGISTER,
        ),
      ).rejects.toThrow('Terlalu banyak percobaan');
      expect(ctx.otpRepository.update).not.toHaveBeenCalled();
    });

    it('kode benar: ditandai terpakai (atomik, WHERE is_used = false) dan email register diverifikasi', async () => {
      const ctx = build();
      const { code, row } = await issueOtp(ctx);
      ctx.otpRepository.findOne.mockResolvedValue(row);

      const result = await ctx.service.verifyOtp(
        'jane@example.com',
        code,
        OtpPurpose.REGISTER,
      );

      expect(result).toEqual({
        userId: 1,
        email: 'jane@example.com',
        otpId: 5,
      });
      const [criteria, patch] = ctx.otpRepository.update.mock.calls[1];
      expect(criteria).toEqual({ id: 5, isUsed: false });
      expect(patch).toMatchObject({ isUsed: true });
      expect(ctx.usersService.markEmailVerified).toHaveBeenCalledWith(1);
    });

    it('dua request dengan kode benar bersamaan: yang kedua gagal menandai terpakai', async () => {
      const ctx = build();
      const { code, row } = await issueOtp(ctx, OtpPurpose.FORGOT_PASSWORD);
      ctx.otpRepository.findOne.mockResolvedValue(row);
      ctx.otpRepository.update
        .mockResolvedValueOnce({ affected: 1 }) // claim attempt
        .mockResolvedValueOnce({ affected: 0 }); // sudah dipakai request lain

      await expect(
        ctx.service.verifyOtp(
          'jane@example.com',
          code,
          OtpPurpose.FORGOT_PASSWORD,
        ),
      ).rejects.toThrow('sudah digunakan');
    });

    it('OTP lama berformat plaintext (sebelum hardening) tidak pernah cocok', async () => {
      const ctx = build();
      const { row } = await issueOtp(ctx);
      ctx.otpRepository.findOne.mockResolvedValue({
        ...row,
        otpCode: '123456',
      });
      await expect(
        ctx.service.verifyOtp(
          'jane@example.com',
          '123456',
          OtpPurpose.REGISTER,
        ),
      ).rejects.toThrow('Kode OTP salah');
    });

    it('OTP kedaluwarsa ditolak tanpa menghabiskan jatah', async () => {
      const ctx = build();
      const { row } = await issueOtp(ctx);
      ctx.otpRepository.findOne.mockResolvedValue({
        ...row,
        expiredAt: new Date(Date.now() - 1000),
      });
      await expect(
        ctx.service.verifyOtp(
          'jane@example.com',
          '000000',
          OtpPurpose.REGISTER,
        ),
      ).rejects.toThrow('kedaluwarsa');
      expect(ctx.otpRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('resendOtp (C2 / M7)', () => {
    it('email tidak terdaftar: tidak error, tidak mengirim apa pun', async () => {
      const ctx = build();
      ctx.usersService.findByEmail.mockResolvedValue(null);
      await expect(
        ctx.service.resendOtp('ghost@example.com', OtpPurpose.REGISTER),
      ).resolves.toBeUndefined();
      expect(ctx.mailService.sendOtpEmail).not.toHaveBeenCalled();
    });

    it('purpose register untuk email yang sudah terverifikasi: tidak mengirim', async () => {
      const ctx = build();
      ctx.user.isEmailVerified = true;
      await ctx.service.resendOtp('jane@example.com', OtpPurpose.REGISTER);
      expect(ctx.mailService.sendOtpEmail).not.toHaveBeenCalled();
    });

    it('cooldown: pengiriman < 60 detik sejak yang terakhir -> 429 OTP_COOLDOWN', async () => {
      const ctx = build();
      ctx.otpRepository.findOne.mockResolvedValue({
        lastSentAt: new Date(Date.now() - 10_000),
        resendCount: 0,
      });
      await expect(
        ctx.service.resendOtp('jane@example.com', OtpPurpose.REGISTER),
      ).rejects.toMatchObject({
        response: { statusCode: 429, code: 'OTP_COOLDOWN' },
      });
      expect(ctx.otpRepository.save).not.toHaveBeenCalled();
    });

    it('kuota: 5 kiriman dalam 1 jam -> 429 OTP_QUOTA_EXCEEDED', async () => {
      const ctx = build();
      ctx.otpRepository.findOne.mockResolvedValue({
        lastSentAt: new Date(Date.now() - 120_000),
        resendCount: 4,
      });
      ctx.otpRepository.count.mockResolvedValue(5);
      await expect(
        ctx.service.resendOtp('jane@example.com', OtpPurpose.FORGOT_PASSWORD),
      ).rejects.toMatchObject({
        response: { statusCode: 429, code: 'OTP_QUOTA_EXCEEDED' },
      });
      expect(ctx.mailService.sendOtpEmail).not.toHaveBeenCalled();
    });

    it('mengirim OTP baru bila cooldown & kuota aman, resendCount bertambah', async () => {
      const ctx = build();
      ctx.otpRepository.findOne.mockResolvedValue({
        lastSentAt: new Date(Date.now() - 120_000),
        resendCount: 2,
      });
      await ctx.service.resendOtp(
        'jane@example.com',
        OtpPurpose.FORGOT_PASSWORD,
      );
      expect(ctx.otpRepository.save.mock.calls[0][0].resendCount).toBe(3);
      expect(ctx.mailService.sendOtpEmail).toHaveBeenCalledTimes(1);
    });
  });

  describe('consumeForgotPasswordSession (sekali pakai)', () => {
    it('update atomik terikat ke otpId, user, dan purpose; affected 0 -> ditolak', async () => {
      const ctx = build();
      await ctx.service.consumeForgotPasswordSession(5, 1);
      expect(ctx.otpRepository.update.mock.calls[0][0]).toEqual({
        id: 5,
        userId: 1,
        purpose: OtpPurpose.FORGOT_PASSWORD,
        verifiedAt: Not(IsNull()),
      });

      ctx.otpRepository.update.mockResolvedValueOnce({ affected: 0 });
      await expect(
        ctx.service.consumeForgotPasswordSession(5, 1),
      ).rejects.toThrow('Sesi reset password sudah digunakan');
    });
  });
});
