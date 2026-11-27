import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { CryptographyService } from './cryptography.service';

// minimal 8 karakter, minimal 1 huruf besar, minimal 1 angka, minimal 1 simbol
const PASSWORD_REGEX = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
const PASSWORD_POLICY_MESSAGE =
  'Password minimal 8 karakter dan harus mengandung minimal 1 huruf besar, 1 angka, dan 1 simbol';

// bcrypt hanya memakai 72 byte pertama — di atas itu ditolak (bukan dipotong diam-diam).
export const MAX_PASSWORD_BYTES = 72;
export const BCRYPT_COST = 12;

// Ciphertext transport berlaku singkat: plaintext yang dienkripsi berformat "v1:<epoch-ms>:<password>".
// Hash lama dari database (cipher AES tanpa prefix/timestamp) atau cipher yang sudah lama TIDAK diterima sebagai
// kredensial login/registrasi, sehingga nilai password_hash yang bocor tidak bisa di-replay.
export const TRANSPORT_PREFIX = 'v1';
export const TRANSPORT_MAX_AGE_MS = 10 * 60 * 1000;
const TRANSPORT_MAX_FUTURE_SKEW_MS = 30 * 1000;

export interface PasswordRecord {
  passwordHash: string;
  passwordEncrypted: string | null;
}

export interface PasswordVerifyResult {
  ok: boolean;
  // true bila hash masih format lama (AES reversible) dan perlu ditulis ulang sebagai bcrypt + escrow.
  needsUpgrade: boolean;
}

// Satu-satunya tempat yang menangani password pengguna:
// - decryptTransport : cipherText dari FE (hasil POST /cryptography/encrypt) -> plaintext, HANYA untuk transport.
// - assertStrength   : kebijakan password (dipakai register, ganti password, admin).
// - hashForStorage   : password_hash = bcrypt (cost 12), password_encrypted = RSA-OAEP-SHA256 (escrow,
//                      public key di env; private key TIDAK ada di server sehingga server tidak bisa mendekripsinya).
// - verify           : bcrypt.compare; hash lama (AES `iv:cipher`) tetap diverifikasi lalu ditandai perlu upgrade.
@Injectable()
export class PasswordService {
  private readonly logger = new Logger(PasswordService.name);
  private escrowPublicKey: string | null | undefined;
  private dummyHash?: Promise<string>;

  constructor(
    private readonly cryptographyService: CryptographyService,
    private readonly configService: ConfigService,
  ) {}

  //============================ ENCRYPT / DECRYPT PASSWORD TRANSPORT (FRONTEND) ==============================
  // Dipakai POST /cryptography/encrypt: membungkus password + waktu pembuatan.
  encryptTransport(plainPassword: string): string {
    return this.cryptographyService.encrypt(
      `${TRANSPORT_PREFIX}:${Date.now()}:${plainPassword}`,
    );
  }

  decryptTransport(cipherText: string): string {
    let decrypted: string;
    try {
      decrypted = this.cryptographyService.decrypt(cipherText);
    } catch {
      throw new BadRequestException('Format password tidak valid');
    }

    const match = /^v1:(\d{13}):([\s\S]*)$/.exec(decrypted);
    if (!match) {
      // mis. nilai password_hash lama yang bocor dari database dipakai sebagai kredensial
      throw new BadRequestException('Format password tidak valid');
    }
    const issuedAt = Number(match[1]);
    const age = Date.now() - issuedAt;
    if (age > TRANSPORT_MAX_AGE_MS || age < -TRANSPORT_MAX_FUTURE_SKEW_MS) {
      throw new BadRequestException(
        'Password kedaluwarsa, silakan kirim ulang',
      );
    }
    return match[2];
  }
  //=======================================================================

  //============================ VALIDASI KEKUATAN PASSWORD ==============================
  assertStrength(plainPassword: string): void {
    if (
      typeof plainPassword !== 'string' ||
      !PASSWORD_REGEX.test(plainPassword) ||
      Buffer.byteLength(plainPassword, 'utf8') > MAX_PASSWORD_BYTES
    ) {
      throw new BadRequestException(PASSWORD_POLICY_MESSAGE);
    }
  }

  //============================ VALIDASI PASSWORD SAMA DENGAN KONFIRMASI ==============================
  assertMatch(password: string, confirmPassword: string): void {
    if (password !== confirmPassword) {
      throw new BadRequestException(
        'Password dan konfirmasi password tidak sama',
      );
    }
  }
  //=======================================================================

  //============================ HASH UNTUK DISIMPAN (bcrypt + escrow RSA) ==============================
  async hashForStorage(plainPassword: string): Promise<PasswordRecord> {
    if (Buffer.byteLength(plainPassword, 'utf8') > MAX_PASSWORD_BYTES) {
      throw new BadRequestException(PASSWORD_POLICY_MESSAGE);
    }
    const passwordHash = await bcrypt.hash(plainPassword, BCRYPT_COST);
    return { passwordHash, passwordEncrypted: this.escrow(plainPassword) };
  }
  //=======================================================================

  //============================ VERIFIKASI PASSWORD ==============================
  async verify(
    plainPassword: string,
    user: { passwordHash?: string | null },
  ): Promise<PasswordVerifyResult> {
    const stored = user.passwordHash;
    if (!stored) {
      return { ok: false, needsUpgrade: false };
    }

    if (this.isBcryptHash(stored)) {
      if (Buffer.byteLength(plainPassword, 'utf8') > MAX_PASSWORD_BYTES) {
        return { ok: false, needsUpgrade: false };
      }
      const ok = await bcrypt.compare(plainPassword, stored);
      return { ok, needsUpgrade: false };
    }

    // Hash lama (AES reversible) — verifikasi lalu minta di-upgrade (lazy migration saat login).
    let storedPlain: string;
    try {
      storedPlain = this.cryptographyService.decrypt(stored);
    } catch {
      return { ok: false, needsUpgrade: false };
    }
    const ok = this.safeEqual(plainPassword, storedPlain);
    return { ok, needsUpgrade: ok };
  }
  //=======================================================================

  //============================ HELPER: PEMBANDING WAKTU-KONSTAN ==============================
  // Kedua sisi di-hash dulu agar panjangnya sama (timingSafeEqual mensyaratkan panjang sama).
  private safeEqual(a: string, b: string): boolean {
    const left = crypto.createHash('sha256').update(a).digest();
    const right = crypto.createHash('sha256').update(b).digest();
    return crypto.timingSafeEqual(left, right);
  }

  // Hash dummy (dibuat sekali, dari string acak) untuk menyamakan waktu respons login saat email tidak terdaftar.
  async burnTime(plainPassword: string): Promise<void> {
    this.dummyHash ??= bcrypt.hash(
      crypto.randomBytes(16).toString('hex'),
      BCRYPT_COST,
    );
    await bcrypt.compare(
      plainPassword.slice(0, MAX_PASSWORD_BYTES),
      await this.dummyHash,
    );
  }

  isBcryptHash(value: string): boolean {
    return /^\$2[abxy]\$\d{2}\$/.test(value);
  }

  //============================ HELPER: ESCROW RSA-OAEP-SHA256 ==============================
  private escrow(plainPassword: string): string | null {
    const publicKey = this.getEscrowPublicKey();
    if (!publicKey) {
      return null;
    }
    const encrypted = crypto.publicEncrypt(
      {
        key: publicKey,
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      },
      Buffer.from(plainPassword, 'utf8'),
    );
    return encrypted.toString('base64');
  }

  private getEscrowPublicKey(): string | null {
    if (this.escrowPublicKey !== undefined) {
      return this.escrowPublicKey;
    }

    const raw = this.configService.get<string>('PASSWORD_ESCROW_PUBLIC_KEY');
    if (!raw) {
      if (process.env.NODE_ENV === 'production') {
        throw new InternalServerErrorException(
          'PASSWORD_ESCROW_PUBLIC_KEY wajib diisi di production',
        );
      }
      this.logger.warn(
        'PASSWORD_ESCROW_PUBLIC_KEY belum diisi — kolom password_encrypted tidak diisi (hanya diizinkan di luar production)',
      );
      this.escrowPublicKey = null;
      return null;
    }

    // Env menyimpan PEM yang di-encode base64 (satu baris); PEM mentah juga diterima.
    const pem = raw.includes('BEGIN PUBLIC KEY')
      ? raw.replace(/\\n/g, '\n')
      : Buffer.from(raw, 'base64').toString('utf8');
    try {
      crypto.createPublicKey(pem);
    } catch {
      throw new InternalServerErrorException(
        'PASSWORD_ESCROW_PUBLIC_KEY tidak valid',
      );
    }
    this.escrowPublicKey = pem;
    return pem;
  }
}
