import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service';
import { PasswordService } from '../cryptography/password.service';
import { LoginDto } from './dto/login.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { ResendOtpDto } from './dto/resend-otp.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserRole } from '../user-roles/entities/user-role.entity';
import { OtpService } from './otp/otp.service';
import { OtpPurpose } from './otp/otp-purpose.enum';
import { TokenRevocationService } from './token/token-revocation.service';
import { PasswordResetTokenService } from './token/password-reset-token.service';
import type { AuthenticatedUser } from './strategies/jwt.strategy';
import { randomUUID } from 'crypto';
import {
  AppErrorCode,
  appForbidden,
  appUnauthorized,
} from '../../../common/errors/app-error';

const INVALID_CREDENTIALS_MESSAGE = 'Email atau password salah';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly passwordService: PasswordService,
    private readonly otpService: OtpService,
    private readonly tokenRevocationService: TokenRevocationService,
    private readonly passwordResetTokenService: PasswordResetTokenService,

    @InjectRepository(UserRole)
    private readonly userRoleRepository: Repository<UserRole>,
  ) {}

  //============================== VALIDATE USER ===================================
  // Urutan pengecekan sengaja begini supaya tidak jadi oracle: password diverifikasi DULU, baru status
  // akun (nonaktif / email belum terverifikasi) — pesan khusus hanya muncul untuk yang sudah membuktikan
  // dirinya pemilik akun.
  async validateUser(loginDto: LoginDto) {
    const user = await this.usersService.findByEmail(loginDto.email);

    // cipherText dari client -> plaintext (hanya transport); gagal decrypt = kredensial salah
    let incomingPassword: string | null = null;
    try {
      incomingPassword = this.passwordService.decryptTransport(
        loginDto.password,
      );
    } catch {
      incomingPassword = null;
    }

    if (!user || incomingPassword === null) {
      // samakan waktu respons dengan jalur yang menjalankan bcrypt (anti timing-oracle user enumeration)
      await this.passwordService.burnTime(incomingPassword ?? '');
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    const { ok, needsUpgrade } = await this.passwordService.verify(
      incomingPassword,
      user,
    );
    if (!ok) {
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    if (!user.active || user.deletedAt) {
      throw appUnauthorized(
        AppErrorCode.ACCOUNT_INACTIVE,
        'Akun Anda tidak aktif, silakan hubungi admin',
      );
    }

    if (!user.isEmailVerified) {
      throw appForbidden(
        'Email belum diverifikasi, silakan verifikasi email Anda terlebih dahulu',
        AppErrorCode.EMAIL_NOT_VERIFIED,
      );
    }

    if (needsUpgrade) {
      await this.upgradeLegacyPassword(user.id, incomingPassword);
    }

    return user;
  }
  //=======================================================================

  //=========================== LOGIN =====================================
  async login(loginDto: LoginDto) {
    const user = await this.validateUser(loginDto);
    const payload = {
      sub: user.id,
      email: user.email,
      fullname: user.fullname,
    };

    const { roles, listRoles } = await this.getUserRoles(user.id);

    return {
      // jwtid (jti) unik per login supaya token ini bisa dicabut sendiri saat logout.
      access_token: await this.jwtService.signAsync(payload, {
        jwtid: randomUUID(),
      }),
      user: {
        id: user.id,
        email: user.email,
        fullname: user.fullname,
        phoneNumber: user.phoneNumber,
        isEmailVerified: user.isEmailVerified,
        isPhoneVerified: user.isPhoneVerified,
      },
      roles,
      listRoles,
    };
  }
  //=======================================================================

  //============================= LOGOUT ==================================
  // Hanya mencabut token yang dipakai request ini — sesi di perangkat lain tetap aktif.
  async logout(user: AuthenticatedUser) {
    await this.tokenRevocationService.revoke(user.jti, user.userId, user.exp);
    return null;
  }
  //=======================================================================

  //========================== VERIFY OTP =================================
  async verifyOtp(dto: VerifyOtpDto) {
    const result = await this.otpService.verifyOtp(
      dto.email,
      dto.otpCode,
      dto.purpose,
    );

    const response: {
      email: string;
      purpose: OtpPurpose;
      verified: true;
      resetToken?: string;
    } = {
      email: result.email,
      purpose: dto.purpose,
      verified: true,
    };

    // OTP forgot password terverifikasi -> beri resetToken (JWT berumur singkat, secret terpisah).
    // change-password wajib membawa token ini, bukan sekadar email.
    if (dto.purpose === OtpPurpose.FORGOT_PASSWORD) {
      response.resetToken = await this.passwordResetTokenService.issue(
        result.userId,
        result.otpId,
      );
    }

    return response;
  }
  //=======================================================================

  //========================== RESEND OTP =================================
  async resendOtp(dto: ResendOtpDto) {
    await this.otpService.resendOtp(dto.email, dto.purpose);

    // selalu sukses generik, termasuk untuk email yang tidak terdaftar (anti user enumeration)
    return {
      email: dto.email,
      purpose: dto.purpose,
      sent: true,
    };
  }
  //=======================================================================

  //========================== FORGOT PASSWORD =================================
  async forgotPassword(dto: ForgotPasswordDto) {
    await this.otpService.resendOtp(dto.email, OtpPurpose.FORGOT_PASSWORD);

    return {
      email: dto.email,
      purpose: OtpPurpose.FORGOT_PASSWORD,
      sent: true,
    };
  }
  //=======================================================================

  //========================== CHANGE PASSWORD (DENGAN resetToken DARI VERIFY OTP FORGOT PASSWORD) ====
  async changePassword(dto: ChangePasswordDto) {
    // identitas user diambil dari token (bukan dari body), jadi hanya pemegang token hasil verifikasi OTP yang bisa lanjut
    const { userId, otpId } = await this.passwordResetTokenService.verify(
      dto.resetToken,
    );

    const newPassword = this.passwordService.decryptTransport(dto.newPassword);
    const confirmNewPassword = this.passwordService.decryptTransport(
      dto.confirmNewPassword,
    );

    this.passwordService.assertMatch(newPassword, confirmNewPassword);
    this.passwordService.assertStrength(newPassword);

    const record = await this.passwordService.hashForStorage(newPassword);

    // sesi reset ditutup setelah validasi lolos, supaya salah ketik password tidak menghabiskan sesi
    await this.otpService.consumeForgotPasswordSession(otpId, userId);

    await this.usersService.setPassword(userId, record);

    const user = await this.usersService.findOne(userId);

    return {
      email: user.email,
      changed: true,
    };
  }
  //=======================================================================

  //==================== PROFILE ==============================
  async profile(userId: number) {
    const user = await this.usersService.findOne(userId);
    const { roles, listRoles } = await this.getUserRoles(userId);

    return {
      id: user.id,
      email: user.email,
      fullname: user.fullname,
      roles,
      listRoles,
    };
  }
  //=======================================================================

  //==================== HELPER: UPGRADE HASH LAMA (AES) -> BCRYPT + ESCROW ==============================
  // Dijalankan setelah login berhasil dengan password yang benar. Kegagalan upgrade tidak boleh
  // menggagalkan login (hash lama tetap valid dan akan dicoba lagi di login berikutnya).
  private async upgradeLegacyPassword(
    userId: number,
    plainPassword: string,
  ): Promise<void> {
    try {
      const record = await this.passwordService.hashForStorage(plainPassword);
      await this.usersService.upgradePasswordStorage(userId, record);
    } catch (error: any) {
      this.logger.warn(
        `Gagal meng-upgrade hash password user ${userId}: ${error.message}`,
      );
    }
  }
  //=======================================================================

  //==================== GET USER ROLES (roles primary + listRoles) ==============================
  private async getUserRoles(userId: number) {
    const userRoles = await this.userRoleRepository.find({
      where: {
        user: {
          id: userId,
        },
      },
      relations: {
        role: true,
      },
    });

    const listRoles = userRoles.map((x) => ({
      id: x.role.id,
      roleName: x.role.roleName,
    }));

    const primary = userRoles.find((x) => x.isPrimary);
    const roles = primary
      ? { id: primary.role.id, roleName: primary.role.roleName }
      : null;

    return { roles, listRoles };
  }
  //=======================================================================
}
