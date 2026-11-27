import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  AppErrorCode,
  appBadRequest,
} from '../../../../common/errors/app-error';

const RESET_TOKEN_TYPE = 'pwd-reset';

export interface ResetTokenPayload {
  userId: number;
  otpId: number;
}

// Reset token = bukti bahwa pemegangnya baru saja lolos verifikasi OTP forgot_password.
// Ditandatangani dengan secret TURUNAN (JWT_SECRET + ':pwd-reset') sehingga tidak pernah bisa lolos
// validasi sebagai access token di JwtStrategy (secret berbeda), dan sebaliknya access token tidak
// bisa dipakai sebagai reset token. Sekali pakai: otpId di-consume saat password diganti.
@Injectable()
export class PasswordResetTokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async issue(userId: number, otpId: number): Promise<string> {
    const minutes = Number(
      this.configService.get('OTP_RESET_SESSION_MINUTES', 10),
    );
    return await this.jwtService.signAsync(
      { sub: userId, otpId, typ: RESET_TOKEN_TYPE },
      {
        secret: this.secret(),
        algorithm: 'HS256',
        expiresIn: Math.max(1, Math.round(minutes * 60)),
      },
    );
  }

  async verify(token: string): Promise<ResetTokenPayload> {
    try {
      const payload = await this.jwtService.verifyAsync<{
        sub: number;
        otpId: number;
        typ: string;
      }>(token, { secret: this.secret(), algorithms: ['HS256'] });

      if (
        payload.typ !== RESET_TOKEN_TYPE ||
        !Number.isInteger(Number(payload.sub)) ||
        !Number.isInteger(Number(payload.otpId))
      ) {
        throw new Error('payload tidak valid');
      }
      return { userId: Number(payload.sub), otpId: Number(payload.otpId) };
    } catch {
      throw appBadRequest(
        AppErrorCode.RESET_TOKEN_INVALID,
        'Sesi reset password tidak valid atau sudah kedaluwarsa, silakan ulangi verifikasi OTP',
      );
    }
  }

  private secret(): string {
    return `${this.configService.getOrThrow<string>('JWT_SECRET')}:pwd-reset`;
  }
}
