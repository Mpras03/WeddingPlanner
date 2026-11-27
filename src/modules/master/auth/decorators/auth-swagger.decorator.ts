import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiBody,
  ApiOkResponse,
  ApiUnauthorizedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { LoginDto } from '../dto/login.dto';
import { VerifyOtpDto } from '../dto/verify-otp.dto';
import { ResendOtpDto } from '../dto/resend-otp.dto';
import { ForgotPasswordDto } from '../dto/forgot-password.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { OtpPurpose } from '../otp/otp-purpose.enum';

export function ApiLogin() {
  return applyDecorators(
    ApiOperation({
      summary: 'Login',
      description:
        'Field "password" harus dikirim dalam bentuk cipherText hasil dari POST /cryptography/encrypt. Login ditolak bila akun nonaktif (401, code ACCOUNT_INACTIVE) atau email belum diverifikasi (403, code EMAIL_NOT_VERIFIED) — pesan khusus itu hanya muncul setelah password terbukti benar. Dibatasi rate limit (429).',
    }),
    ApiBody({
      type: LoginDto,
      examples: {
        example1: {
          summary: 'Contoh request login',
          value: {
            email: 'johndoe@example.com',
            password: 'gk2mQY3f8h1sJd0aB9xLZQ==:8sM3nQpV1cKzT7hD2wRfXg==',
          },
        },
      },
    }),
    ApiOkResponse({
      description: 'Berhasil login',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Login',
          data: {
            access_token:
              'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOjEsImVtYWlsIjoiam9obmRvZUBleGFtcGxlLmNvbSJ9.abc123signature',
            user: {
              id: 1,
              email: 'johndoe@example.com',
              fullname: 'John Doe',
              phoneNumber: '081234567890',
              isEmailVerified: true,
              isPhoneVerified: false,
            },
            roles: {
              id: 1,
              roleName: 'Admin',
            },
            listRoles: [
              { id: 1, roleName: 'Admin' },
              { id: 2, roleName: 'Staff' },
            ],
          },
        },
      },
    }),
    ApiUnauthorizedResponse({
      description:
        'Email atau password salah, atau akun nonaktif (code ACCOUNT_INACTIVE)',
      schema: {
        example: {
          statusCode: 401,
          message: 'Email atau password salah',
          error: 'Unauthorized',
        },
      },
    }),
    ApiForbiddenResponse({
      description:
        'Email belum diverifikasi (code EMAIL_NOT_VERIFIED) — arahkan user ke verifikasi OTP register',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message:
            'Email belum diverifikasi, silakan verifikasi email Anda terlebih dahulu',
          code: 'EMAIL_NOT_VERIFIED',
        },
      },
    }),
    ApiTooManyRequestsResponse({
      description:
        'Terlalu banyak percobaan login, coba lagi beberapa saat lagi',
    }),
  );
}

export function ApiLogout() {
  return applyDecorators(
    ApiBearerAuth('JWT'),
    ApiOperation({
      summary: 'Logout',
      description:
        'Mencabut access token yang dipakai request ini. Setelah logout, token tersebut ditolak (401) oleh semua endpoint walaupun belum expired.',
    }),
    ApiOkResponse({
      description: 'Berhasil logout',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Logout',
          data: null,
        },
      },
    }),
    ApiUnauthorizedResponse({
      description:
        'Token tidak ada, tidak valid, expired, atau sudah di-logout',
    }),
  );
}

export function ApiVerifyOtp() {
  return applyDecorators(
    ApiOperation({
      summary: 'Verify OTP',
      description:
        'Verifikasi kode OTP yang dikirim ke email user, sesuai dengan purpose tertentu (mis. register, forgot_password). Maksimal 5 tebakan per kode OTP. Untuk purpose forgot_password, respons berisi resetToken (berlaku singkat, sekali pakai) yang WAJIB dikirim ke POST /auth/change-password.',
    }),
    ApiBody({
      type: VerifyOtpDto,
      examples: {
        example1: {
          summary: 'Contoh request verify OTP',
          value: {
            email: 'johndoe@example.com',
            otpCode: '123456',
            purpose: OtpPurpose.REGISTER,
          },
        },
      },
    }),
    ApiOkResponse({
      description: 'Berhasil verifikasi OTP',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Verify OTP',
          data: {
            email: 'johndoe@example.com',
            purpose: OtpPurpose.FORGOT_PASSWORD,
            verified: true,
            resetToken:
              'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOjEsIm90cElkIjoxMn0.signature (hanya untuk purpose forgot_password)',
          },
        },
      },
    }),
    ApiBadRequestResponse({
      description:
        'Kode OTP salah, kedaluwarsa, sudah digunakan, atau terlalu banyak percobaan',
      schema: {
        example: {
          statusCode: 400,
          message: 'Kode OTP salah',
          error: 'Bad Request',
        },
      },
    }),
    ApiTooManyRequestsResponse({
      description: 'Terlalu banyak permintaan (rate limit)',
    }),
  );
}

export function ApiResendOtp() {
  return applyDecorators(
    ApiOperation({
      summary: 'Resend OTP',
      description:
        'Mengirim ulang kode OTP baru ke email user untuk purpose tertentu. Respons selalu sukses generik walau email tidak terdaftar (anti user enumeration). Jeda minimal 60 detik antar pengiriman (429 OTP_COOLDOWN) dan maksimal 5 pengiriman per jam (429 OTP_QUOTA_EXCEEDED).',
    }),
    ApiBody({
      type: ResendOtpDto,
      examples: {
        example1: {
          summary: 'Contoh request resend OTP',
          value: {
            email: 'johndoe@example.com',
            purpose: OtpPurpose.REGISTER,
          },
        },
      },
    }),
    ApiOkResponse({
      description: 'Berhasil mengirim ulang OTP',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Resend OTP',
          data: {
            email: 'johndoe@example.com',
            purpose: OtpPurpose.REGISTER,
            sent: true,
          },
        },
      },
    }),
    ApiTooManyRequestsResponse({
      description:
        'Cooldown 60 detik belum lewat (code OTP_COOLDOWN) atau kuota per jam habis (code OTP_QUOTA_EXCEEDED)',
      schema: {
        example: {
          statusCode: 429,
          error: 'Too Many Requests',
          message: 'Tunggu 60 detik sebelum meminta kode OTP baru',
          code: 'OTP_COOLDOWN',
        },
      },
    }),
  );
}

export function ApiForgotPassword() {
  return applyDecorators(
    ApiOperation({
      summary: 'Forgot Password',
      description:
        'Mengirim kode OTP purpose forgot_password ke email user. Respons selalu sukses generik walau email tidak terdaftar; cooldown & kuota sama seperti resend OTP.',
    }),
    ApiBody({
      type: ForgotPasswordDto,
      examples: {
        example1: {
          summary: 'Contoh request forgot password',
          value: {
            email: 'johndoe@example.com',
          },
        },
      },
    }),
    ApiOkResponse({
      description: 'Berhasil mengirim OTP forgot password',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Forgot Password',
          data: {
            email: 'johndoe@example.com',
            purpose: OtpPurpose.FORGOT_PASSWORD,
            sent: true,
          },
        },
      },
    }),
    ApiTooManyRequestsResponse({
      description:
        'Cooldown (OTP_COOLDOWN) / kuota (OTP_QUOTA_EXCEEDED) / rate limit',
    }),
  );
}

export function ApiChangePassword() {
  return applyDecorators(
    ApiOperation({
      summary: 'Change Password',
      description:
        'Mengubah password user. Wajib membawa resetToken dari POST /auth/verify-otp (purpose forgot_password); user diambil dari token, bukan dari email di body. Token sekali pakai. Setelah password diganti, semua sesi/token login lama otomatis tidak berlaku. Field password harus dikirim dalam bentuk cipherText hasil dari POST /cryptography/encrypt.',
    }),
    ApiBody({
      type: ChangePasswordDto,
      examples: {
        example1: {
          summary: 'Contoh request change password',
          value: {
            resetToken:
              'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOjEsIm90cElkIjoxMn0.signature',
            newPassword: 'gk2mQY3f8h1sJd0aB9xLZQ==:8sM3nQpV1cKzT7hD2wRfXg==',
            confirmNewPassword:
              'gk2mQY3f8h1sJd0aB9xLZQ==:8sM3nQpV1cKzT7hD2wRfXg==',
          },
        },
      },
    }),
    ApiOkResponse({
      description: 'Berhasil mengubah password',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Change Password',
          data: {
            email: 'johndoe@example.com',
            changed: true,
          },
        },
      },
    }),
    ApiBadRequestResponse({
      description:
        'resetToken tidak valid/kedaluwarsa/sudah dipakai (code RESET_TOKEN_INVALID), atau password tidak sama/tidak kuat',
      schema: {
        example: {
          statusCode: 400,
          error: 'Bad Request',
          message:
            'Sesi reset password tidak valid atau sudah kedaluwarsa, silakan ulangi verifikasi OTP',
          code: 'RESET_TOKEN_INVALID',
        },
      },
    }),
    ApiTooManyRequestsResponse({
      description: 'Terlalu banyak permintaan (rate limit)',
    }),
  );
}

export function ApiProfile() {
  return applyDecorators(
    ApiBearerAuth('JWT'),
    ApiOperation({ summary: 'Get Profile' }),
    ApiOkResponse({
      description: 'Berhasil mengambil data profile user yang sedang login',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Get Profile',
          data: {
            id: 1,
            email: 'johndoe@example.com',
            fullname: 'John Doe',
            roles: {
              id: 1,
              roleName: 'Admin',
            },
            listRoles: [
              { id: 1, roleName: 'Admin' },
              { id: 2, roleName: 'Staff' },
            ],
          },
        },
      },
    }),
    ApiUnauthorizedResponse({
      description: 'Token tidak valid atau tidak ada',
      schema: {
        example: {
          statusCode: 401,
          message: 'Unauthorized',
          error: 'Unauthorized',
        },
      },
    }),
  );
}
