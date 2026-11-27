import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { Otp } from '../entities/otp.entity';
import { MailService } from '../mail/mail.service';
import { OtpPurpose } from './otp-purpose.enum';
import { UsersService } from '../../users/users.service';
import {
  AppErrorCode,
  appTooManyRequests,
} from '../../../../common/errors/app-error';

const OTP_LENGTH = 6;
export const MAX_ATTEMPT_COUNT = 5;
// Jeda minimal antar pengiriman OTP untuk (user, purpose) yang sama.
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
// Kuota pengiriman OTP per (user, purpose) dalam 1 jam terakhir.
export const OTP_MAX_SENDS_PER_HOUR = 5;

export interface VerifiedOtp {
  userId: number;
  email: string;
  otpId: number;
}

@Injectable()
export class OtpService {
  constructor(
    @InjectRepository(Otp)
    private readonly otpRepository: Repository<Otp>,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
  ) {}

  //=========================== GENERATE, SIMPAN, DAN KIRIM OTP VIA EMAIL ===========================
  async sendOtp(
    userId: number,
    email: string,
    purpose: OtpPurpose,
  ): Promise<void> {
    await this.generateAndSendOtp(userId, email, purpose);
  }
  //=======================================================================

  //=========================== KIRIM ULANG OTP (RESEND / FORGOT PASSWORD) ===========================
  // Respons selalu generik: email yang tidak terdaftar (atau sudah terverifikasi untuk purpose REGISTER)
  // diperlakukan sama seperti sukses — tidak ada kode OTP yang dikirim, tetapi penelepon tidak bisa
  // membedakannya (mencegah user enumeration).
  async resendOtp(email: string, purpose: OtpPurpose): Promise<void> {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      return;
    }
    if (purpose === OtpPurpose.REGISTER && user.isEmailVerified) {
      return;
    }

    await this.generateAndSendOtp(user.id, user.email, purpose);
  }
  //=======================================================================

  //=========================== VERIFIKASI OTP ===========================
  async verifyOtp(
    email: string,
    otpCode: string,
    purpose: OtpPurpose,
  ): Promise<VerifiedOtp> {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      throw new BadRequestException('Email atau kode OTP tidak valid');
    }

    const otp = await this.findActiveOtp(user.id, purpose);

    if (!otp) {
      throw new BadRequestException(
        'Kode OTP tidak ditemukan atau sudah digunakan, silakan minta kode OTP baru',
      );
    }

    if (otp.attemptCount >= MAX_ATTEMPT_COUNT) {
      throw new BadRequestException(
        'Terlalu banyak percobaan yang salah, silakan minta kode OTP baru',
      );
    }

    if (otp.expiredAt.getTime() < Date.now()) {
      throw new BadRequestException(
        'Kode OTP sudah kedaluwarsa, silakan minta kode OTP baru',
      );
    }

    // Setiap tebakan menghabiskan 1 jatah SECARA ATOMIK di database (UPDATE ... WHERE attempt_count < max),
    // sebelum kode dibandingkan. Request paralel tidak bisa melewati batas karena baris yang sama
    // hanya bisa di-increment sampai MAX_ATTEMPT_COUNT.
    const claimed = await this.otpRepository.update(
      { id: otp.id, attemptCount: LessThan(MAX_ATTEMPT_COUNT), isUsed: false },
      { attemptCount: () => 'attempt_count + 1', modifiedAt: new Date() },
    );
    if (!claimed.affected) {
      throw new BadRequestException(
        'Terlalu banyak percobaan yang salah, silakan minta kode OTP baru',
      );
    }

    if (!this.isCodeMatch(user.id, purpose, otpCode, otp.otpCode)) {
      throw new BadRequestException('Kode OTP salah');
    }

    // Tandai terpakai secara atomik: dua request dengan kode benar yang bersamaan hanya satu yang lolos.
    const now = new Date();
    const consumed = await this.otpRepository.update(
      { id: otp.id, isUsed: false },
      { isUsed: true, verifiedAt: now, modifiedAt: now },
    );
    if (!consumed.affected) {
      throw new BadRequestException(
        'Kode OTP tidak ditemukan atau sudah digunakan, silakan minta kode OTP baru',
      );
    }

    if (purpose === OtpPurpose.REGISTER) {
      await this.usersService.markEmailVerified(user.id);
    }

    return { userId: user.id, email: user.email, otpId: Number(otp.id) };
  }
  //=======================================================================

  //=========================== TUTUP SESI RESET PASSWORD (sekali pakai) ===========================
  // Sesi reset = OTP forgot password yang sudah terverifikasi (verifiedAt terisi) dan dipegang lewat
  // resetToken. Setelah password berhasil diganti, verifiedAt dikosongkan supaya token yang sama tidak
  // bisa dipakai lagi. Update atomik (WHERE verified_at IS NOT NULL) mencegah dua request change-password
  // bersamaan sama-sama lolos.
  async consumeForgotPasswordSession(
    otpId: number,
    userId: number,
  ): Promise<void> {
    const result = await this.otpRepository.update(
      {
        id: otpId,
        userId,
        purpose: OtpPurpose.FORGOT_PASSWORD,
        verifiedAt: Not(IsNull()),
      },
      { verifiedAt: null as unknown as Date, modifiedAt: new Date() },
    );
    if (!result.affected) {
      throw new BadRequestException(
        'Sesi reset password sudah digunakan, silakan minta OTP baru',
      );
    }
  }
  //=======================================================================

  //============================ HELPER: CARI OTP AKTIF (BELUM DIPAKAI) ==============================
  private async findActiveOtp(
    userId: number,
    purpose: OtpPurpose,
  ): Promise<Otp | null> {
    return await this.otpRepository.findOne({
      where: { userId, purpose, isUsed: false },
      order: { createdAt: 'DESC' },
    });
  }
  //=======================================================================

  //============================ HELPER: GENERATE, SIMPAN, DAN KIRIM OTP BARU ==============================
  private async generateAndSendOtp(
    userId: number,
    email: string,
    purpose: OtpPurpose,
  ): Promise<void> {
    const now = new Date();

    // Cooldown & kuota dicek sebelum kode baru dibuat — tiap OTP baru = jatah tebakan baru, jadi
    // pengiriman harus dibatasi supaya jatah tebakan total tidak tak terbatas.
    const latest = await this.otpRepository.findOne({
      where: { userId, purpose },
      order: { lastSentAt: 'DESC' },
    });
    if (
      latest &&
      now.getTime() - latest.lastSentAt.getTime() <
        OTP_RESEND_COOLDOWN_SECONDS * 1000
    ) {
      throw appTooManyRequests(
        AppErrorCode.OTP_COOLDOWN,
        `Tunggu ${OTP_RESEND_COOLDOWN_SECONDS} detik sebelum meminta kode OTP baru`,
      );
    }

    const sentInLastHour = await this.otpRepository.count({
      where: {
        userId,
        purpose,
        createdAt: MoreThanOrEqual(new Date(now.getTime() - 60 * 60 * 1000)),
      },
    });
    if (sentInLastHour >= OTP_MAX_SENDS_PER_HOUR) {
      throw appTooManyRequests(
        AppErrorCode.OTP_QUOTA_EXCEEDED,
        'Batas permintaan kode OTP per jam tercapai, silakan coba lagi nanti',
      );
    }

    const otpCode = this.generateOtpCode();
    const expiresInMinutes = Number(
      this.configService.get('OTP_EXPIRES_IN_MINUTES', 5),
    );

    const otp = this.otpRepository.create({
      userId,
      // Hanya digest (HMAC) yang disimpan — kode asli hanya ada di email.
      otpCode: this.hashOtp(userId, purpose, otpCode),
      purpose,
      resendCount: latest ? latest.resendCount + 1 : 0,
      expiredAt: new Date(now.getTime() + expiresInMinutes * 60 * 1000),
      lastSentAt: now,
      createdAt: now,
      createdBy: email,
    });
    await this.otpRepository.save(otp);

    await this.mailService.sendOtpEmail(email, otpCode, purpose);
  }
  //=======================================================================

  //============================ HELPER: HASH & BANDINGKAN OTP ==============================
  // HMAC-SHA256 dengan kunci turunan JWT_SECRET (hex 64 karakter, muat di kolom otp_code length 100).
  private hashOtp(
    userId: number,
    purpose: OtpPurpose,
    otpCode: string,
  ): string {
    const key = `${this.configService.getOrThrow<string>('JWT_SECRET')}:otp`;
    return crypto
      .createHmac('sha256', key)
      .update(`${userId}:${purpose}:${otpCode}`)
      .digest('hex');
  }

  private isCodeMatch(
    userId: number,
    purpose: OtpPurpose,
    submittedCode: string,
    storedDigest: string,
  ): boolean {
    const submitted = Buffer.from(
      this.hashOtp(userId, purpose, submittedCode),
      'utf8',
    );
    const stored = Buffer.from(storedDigest ?? '', 'utf8');
    // OTP lama (plaintext, sebelum hardening) panjangnya berbeda -> otomatis tidak cocok.
    return (
      submitted.length === stored.length &&
      crypto.timingSafeEqual(submitted, stored)
    );
  }
  //=======================================================================

  //============================ HELPER: GENERATE KODE OTP NUMERIK ==============================
  private generateOtpCode(): string {
    return crypto
      .randomInt(0, 10 ** OTP_LENGTH)
      .toString()
      .padStart(OTP_LENGTH, '0');
  }
  //=======================================================================
}
