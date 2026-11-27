import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { OtpPurpose } from '../otp/otp-purpose.enum';

const OTP_PURPOSE_LABEL: Record<OtpPurpose, string> = {
  [OtpPurpose.REGISTER]: 'verifikasi email registrasi',
  [OtpPurpose.FORGOT_PASSWORD]: 'reset password',
};

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly resend: Resend;

  constructor(private readonly configService: ConfigService) {
    this.resend = new Resend(this.configService.get<string>('RESEND_API_KEY'));
  }

  //=========================== KIRIM EMAIL OTP ===========================
  async sendOtpEmail(
    to: string,
    otpCode: string,
    purpose: OtpPurpose,
  ): Promise<void> {
    const expiresInMinutes = this.configService.get(
      'OTP_EXPIRES_IN_MINUTES',
      5,
    );
    const purposeLabel = OTP_PURPOSE_LABEL[purpose] ?? purpose;

    const fromName = this.configService.get<string>(
      'MAIL_FROM_NAME',
      'Wedding Planner',
    );
    const fromAddress = this.configService.get<string>(
      'MAIL_FROM_ADDRESS',
      'no-reply@weddingplanner.com',
    );

    try {
      // Resend SDK tidak throw untuk error API (mis. API key / domain salah), tapi mengembalikan { error }
      const { error } = await this.resend.emails.send({
        from: `${fromName} <${fromAddress}>`,
        to,
        subject: `Kode OTP untuk ${purposeLabel}`,
        html: `
          <p>Kode OTP Anda untuk ${purposeLabel} adalah:</p>
          <h2 style="letter-spacing: 4px;">${otpCode}</h2>
          <p>Kode ini berlaku selama ${expiresInMinutes} menit. Jangan bagikan kode ini kepada siapa pun.</p>
        `,
      });
      if (error) {
        throw new Error(`${error.name}: ${error.message}`);
      }
    } catch (error: any) {
      // Gagal kirim email (Resend error / jaringan) -> jangan gagalkan alur utama,
      // cukup log kegagalannya. Kode OTP TIDAK pernah ditulis ke log (di database hanya digest-nya);
      // user cukup meminta kirim ulang.
      this.logger.warn(
        `Gagal mengirim email OTP ke ${to} untuk purpose "${purpose}". Error: ${error.message}`,
      );
    }
  }
  //=======================================================================
}
