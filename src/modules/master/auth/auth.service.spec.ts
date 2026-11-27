import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { OtpPurpose } from './otp/otp-purpose.enum';

function build() {
  const user: any = {
    id: 1,
    email: 'jane@example.com',
    fullname: 'Jane',
    phoneNumber: '0811',
    passwordHash: 'stored',
    active: true,
    deletedAt: null,
    isEmailVerified: true,
    isPhoneVerified: false,
  };
  const usersService = {
    findByEmail: jest.fn().mockResolvedValue(user),
    findOne: jest.fn().mockResolvedValue(user),
    setPassword: jest.fn().mockResolvedValue(undefined),
    upgradePasswordStorage: jest.fn().mockResolvedValue(undefined),
  };
  const jwtService = { signAsync: jest.fn().mockResolvedValue('signed.jwt') };
  const passwordService = {
    decryptTransport: jest.fn((cipher: string) =>
      cipher.replace('cipher:', ''),
    ),
    verify: jest.fn().mockResolvedValue({ ok: true, needsUpgrade: false }),
    burnTime: jest.fn().mockResolvedValue(undefined),
    hashForStorage: jest.fn().mockResolvedValue({
      passwordHash: '$2b$12$x',
      passwordEncrypted: 'rsa',
    }),
    assertMatch: jest.fn(),
    assertStrength: jest.fn(),
  };
  const otpService = {
    verifyOtp: jest
      .fn()
      .mockResolvedValue({ userId: 1, email: user.email, otpId: 9 }),
    resendOtp: jest.fn().mockResolvedValue(undefined),
    consumeForgotPasswordSession: jest.fn().mockResolvedValue(undefined),
  };
  const tokenRevocationService = { revoke: jest.fn() };
  const resetTokenService = {
    issue: jest.fn().mockResolvedValue('reset.token'),
    verify: jest.fn().mockResolvedValue({ userId: 1, otpId: 9 }),
  };
  const userRoleRepository = { find: jest.fn().mockResolvedValue([]) };

  const service = new AuthService(
    usersService as any,
    jwtService as any,
    passwordService as any,
    otpService as any,
    tokenRevocationService as any,
    resetTokenService as any,
    userRoleRepository as any,
  );
  return {
    service,
    user,
    usersService,
    jwtService,
    passwordService,
    otpService,
    resetTokenService,
  };
}

describe('AuthService', () => {
  describe('login / validateUser', () => {
    it('login sukses mengembalikan access token dan data user', async () => {
      const { service } = build();
      const result = await service.login({
        email: 'jane@example.com',
        password: 'cipher:Passw0rd!x',
      });
      expect(result.access_token).toBe('signed.jwt');
      expect(result.user.email).toBe('jane@example.com');
    });

    it('email tidak terdaftar -> 401 generik dan tetap menjalankan bcrypt dummy (anti timing oracle)', async () => {
      const { service, usersService, passwordService } = build();
      usersService.findByEmail.mockResolvedValue(null);
      await expect(
        service.login({ email: 'ghost@example.com', password: 'cipher:x' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(passwordService.burnTime).toHaveBeenCalled();
      expect(passwordService.verify).not.toHaveBeenCalled();
    });

    it('cipher transport rusak/kedaluwarsa -> 401 generik', async () => {
      const { service, passwordService } = build();
      passwordService.decryptTransport.mockImplementation(() => {
        throw new BadRequestException('Format password tidak valid');
      });
      await expect(
        service.login({ email: 'jane@example.com', password: 'sampah' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('password salah -> 401 dan status akun tidak bocor', async () => {
      const { service, user, passwordService } = build();
      user.active = false;
      user.isEmailVerified = false;
      passwordService.verify.mockResolvedValue({
        ok: false,
        needsUpgrade: false,
      });
      await expect(
        service.login({ email: 'jane@example.com', password: 'cipher:salah' }),
      ).rejects.toMatchObject({ message: 'Email atau password salah' });
    });

    it('akun nonaktif / terhapus -> 401 ACCOUNT_INACTIVE (setelah password benar)', async () => {
      const { service, user } = build();
      user.active = false;
      await expect(
        service.login({ email: 'jane@example.com', password: 'cipher:x' }),
      ).rejects.toMatchObject({
        response: { statusCode: 401, code: 'ACCOUNT_INACTIVE' },
      });

      user.active = true;
      user.deletedAt = new Date();
      await expect(
        service.login({ email: 'jane@example.com', password: 'cipher:x' }),
      ).rejects.toMatchObject({ response: { code: 'ACCOUNT_INACTIVE' } });
    });

    it('email belum diverifikasi -> 403 EMAIL_NOT_VERIFIED', async () => {
      const { service, user } = build();
      user.isEmailVerified = false;
      await expect(
        service.login({ email: 'jane@example.com', password: 'cipher:x' }),
      ).rejects.toMatchObject({
        response: { statusCode: 403, code: 'EMAIL_NOT_VERIFIED' },
      });
    });

    it('hash lama di-upgrade ke bcrypt + escrow setelah login benar (sesi tidak dicabut)', async () => {
      const { service, passwordService, usersService } = build();
      passwordService.verify.mockResolvedValue({
        ok: true,
        needsUpgrade: true,
      });
      await service.login({
        email: 'jane@example.com',
        password: 'cipher:Passw0rd!x',
      });
      expect(passwordService.hashForStorage).toHaveBeenCalledWith('Passw0rd!x');
      expect(usersService.upgradePasswordStorage).toHaveBeenCalledWith(1, {
        passwordHash: '$2b$12$x',
        passwordEncrypted: 'rsa',
      });
      expect(usersService.setPassword).not.toHaveBeenCalled();
    });

    it('kegagalan upgrade hash tidak menggagalkan login', async () => {
      const { service, passwordService, usersService } = build();
      passwordService.verify.mockResolvedValue({
        ok: true,
        needsUpgrade: true,
      });
      usersService.upgradePasswordStorage.mockRejectedValue(
        new Error('db down'),
      );
      await expect(
        service.login({
          email: 'jane@example.com',
          password: 'cipher:Passw0rd!x',
        }),
      ).resolves.toMatchObject({ access_token: 'signed.jwt' });
    });
  });

  describe('verifyOtp', () => {
    it('purpose forgot_password mengembalikan resetToken', async () => {
      const { service, resetTokenService } = build();
      const result = await service.verifyOtp({
        email: 'jane@example.com',
        otpCode: '123456',
        purpose: OtpPurpose.FORGOT_PASSWORD,
      });
      expect(result.resetToken).toBe('reset.token');
      expect(resetTokenService.issue).toHaveBeenCalledWith(1, 9);
    });

    it('purpose register tidak mengeluarkan resetToken', async () => {
      const { service, resetTokenService } = build();
      const result = await service.verifyOtp({
        email: 'jane@example.com',
        otpCode: '123456',
        purpose: OtpPurpose.REGISTER,
      });
      expect(result.resetToken).toBeUndefined();
      expect(resetTokenService.issue).not.toHaveBeenCalled();
    });
  });

  describe('resend / forgot password (anti enumeration)', () => {
    it('selalu membalas sent: true', async () => {
      const { service } = build();
      await expect(
        service.resendOtp({
          email: 'ghost@example.com',
          purpose: OtpPurpose.REGISTER,
        }),
      ).resolves.toMatchObject({ sent: true });
      await expect(
        service.forgotPassword({ email: 'ghost@example.com' }),
      ).resolves.toMatchObject({ sent: true });
    });
  });

  describe('changePassword', () => {
    const dto = {
      resetToken: 'reset.token',
      newPassword: 'cipher:Baru12345!',
      confirmNewPassword: 'cipher:Baru12345!',
    };

    it('menyimpan bcrypt + escrow, menutup sesi reset (sekali pakai), dan menandai passwordChangedAt', async () => {
      const { service, otpService, usersService } = build();
      const result = await service.changePassword(dto);
      expect(otpService.consumeForgotPasswordSession).toHaveBeenCalledWith(
        9,
        1,
      );
      expect(usersService.setPassword).toHaveBeenCalledWith(1, {
        passwordHash: '$2b$12$x',
        passwordEncrypted: 'rsa',
      });
      expect(result).toEqual({ email: 'jane@example.com', changed: true });
    });

    it('resetToken tidak valid ditolak sebelum menyentuh password', async () => {
      const { service, resetTokenService, usersService, otpService } = build();
      resetTokenService.verify.mockRejectedValue(
        new BadRequestException('invalid'),
      );
      await expect(service.changePassword(dto)).rejects.toThrow(
        BadRequestException,
      );
      expect(otpService.consumeForgotPasswordSession).not.toHaveBeenCalled();
      expect(usersService.setPassword).not.toHaveBeenCalled();
    });

    it('password lemah / tidak sama ditolak tanpa menghabiskan sesi reset', async () => {
      const { service, passwordService, otpService } = build();
      passwordService.assertStrength.mockImplementation(() => {
        throw new BadRequestException('lemah');
      });
      await expect(service.changePassword(dto)).rejects.toThrow(
        BadRequestException,
      );
      expect(otpService.consumeForgotPasswordSession).not.toHaveBeenCalled();
    });

    it('sesi yang sudah dipakai ditolak dan password tidak berubah (pemakaian kedua)', async () => {
      const { service, otpService, usersService } = build();
      otpService.consumeForgotPasswordSession.mockRejectedValue(
        new BadRequestException('dipakai'),
      );
      await expect(service.changePassword(dto)).rejects.toThrow(
        BadRequestException,
      );
      expect(usersService.setPassword).not.toHaveBeenCalled();
    });
  });
});
