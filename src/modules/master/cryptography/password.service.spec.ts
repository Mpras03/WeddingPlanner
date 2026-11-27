import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { CryptographyService } from './cryptography.service';
import {
  MAX_PASSWORD_BYTES,
  PasswordService,
  TRANSPORT_MAX_AGE_MS,
} from './password.service';

const PLAIN = 'Passw0rd!x';

// bcrypt cost 12 sengaja lambat; beri ruang saat suite dijalankan paralel di mesin yang sibuk.
jest.setTimeout(60_000);

// Keypair sementara di memori — private key hanya ada di test (di produksi tidak ada di server).
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function build(escrowKeyBase64?: string) {
  process.env.CRYPTO_SECRET_KEY = 'unit-test-crypto-secret-0123456789-abcdef';
  const cryptography = new CryptographyService();
  const config = new ConfigService({
    PASSWORD_ESCROW_PUBLIC_KEY: escrowKeyBase64,
  });
  return { cryptography, service: new PasswordService(cryptography, config) };
}

const escrowEnv = Buffer.from(publicKey).toString('base64');

describe('PasswordService', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  describe('transport (cipherText dari POST /cryptography/encrypt)', () => {
    it('encrypt lalu decrypt mengembalikan password asli', () => {
      const { service } = build();
      expect(service.decryptTransport(service.encryptTransport(PLAIN))).toBe(
        PLAIN,
      );
    });

    it('password yang mengandung ":" tetap utuh', () => {
      const { service } = build();
      const tricky = 'Ab1!:x:y:v1:1234567890123:';
      expect(service.decryptTransport(service.encryptTransport(tricky))).toBe(
        tricky,
      );
    });

    it('menolak cipher AES lama tanpa penanda transport (mis. nilai password_hash lama dari database)', () => {
      const { service, cryptography } = build();
      expect(() =>
        service.decryptTransport(cryptography.encrypt(PLAIN)),
      ).toThrow(BadRequestException);
    });

    it('menolak cipher transport yang sudah kedaluwarsa', () => {
      const { service, cryptography } = build();
      const stale = cryptography.encrypt(
        `v1:${Date.now() - TRANSPORT_MAX_AGE_MS - 1000}:${PLAIN}`,
      );
      expect(() => service.decryptTransport(stale)).toThrow(
        BadRequestException,
      );
    });

    it('menolak cipher dengan waktu di masa depan (jam dipalsukan)', () => {
      const { service, cryptography } = build();
      const future = cryptography.encrypt(
        `v1:${Date.now() + 5 * 60 * 1000}:${PLAIN}`,
      );
      expect(() => service.decryptTransport(future)).toThrow(
        BadRequestException,
      );
    });

    it('menolak cipher rusak / bukan base64 iv:cipher', () => {
      const { service } = build();
      expect(() => service.decryptTransport('bukan-cipher')).toThrow(
        BadRequestException,
      );
    });
  });

  describe('assertStrength', () => {
    const { service } = build();

    it('menerima password yang memenuhi kebijakan', () => {
      expect(() => service.assertStrength(PLAIN)).not.toThrow();
    });

    it.each([
      'Short1!',
      'tanpa-angka-A!',
      'tanpaangka1!',
      'TANPASIMBOL1a',
      'a',
      '',
    ])('menolak password lemah: %p', (weak) => {
      expect(() => service.assertStrength(weak)).toThrow(BadRequestException);
    });

    it('menolak password lebih dari 72 byte (batas bcrypt)', () => {
      const tooLong = 'Aa1!' + 'x'.repeat(MAX_PASSWORD_BYTES);
      expect(() => service.assertStrength(tooLong)).toThrow(
        BadRequestException,
      );
    });

    it('menghitung dalam byte, bukan karakter (emoji = 4 byte)', () => {
      const emoji = 'Aa1!' + '😀'.repeat(18); // 4 + 72 byte
      expect(() => service.assertStrength(emoji)).toThrow(BadRequestException);
    });
  });

  describe('hashForStorage', () => {
    it('password_hash = bcrypt cost 12', async () => {
      const { service } = build(escrowEnv);
      const { passwordHash } = await service.hashForStorage(PLAIN);
      expect(passwordHash).toMatch(/^\$2[aby]\$12\$/);
      expect(await bcrypt.compare(PLAIN, passwordHash)).toBe(true);
    });

    it('password_encrypted = RSA-OAEP-SHA256 yang HANYA bisa dibuka dengan private key (skrip decrypt-password)', async () => {
      const { service } = build(escrowEnv);
      const { passwordEncrypted } = await service.hashForStorage(PLAIN);
      expect(passwordEncrypted).toEqual(expect.any(String));
      expect(passwordEncrypted).not.toContain(PLAIN);

      const decrypted = crypto.privateDecrypt(
        {
          key: privateKey,
          padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256',
        },
        Buffer.from(passwordEncrypted as string, 'base64'),
      );
      expect(decrypted.toString('utf8')).toBe(PLAIN);
    });

    it('escrow acak tiap kali (OAEP): dua hash password sama menghasilkan ciphertext berbeda', async () => {
      const { service } = build(escrowEnv);
      const first = await service.hashForStorage(PLAIN);
      const second = await service.hashForStorage(PLAIN);
      expect(first.passwordEncrypted).not.toBe(second.passwordEncrypted);
      expect(first.passwordHash).not.toBe(second.passwordHash);
    });

    it('menerima public key PEM mentah di env (selain base64)', async () => {
      const { service } = build(publicKey);
      const { passwordEncrypted } = await service.hashForStorage(PLAIN);
      expect(passwordEncrypted).toEqual(expect.any(String));
    });

    it('tanpa public key di luar production: password_encrypted null (dengan peringatan)', async () => {
      process.env.NODE_ENV = 'development';
      const { service } = build(undefined);
      const record = await service.hashForStorage(PLAIN);
      expect(record.passwordEncrypted).toBeNull();
      expect(record.passwordHash.startsWith('$2')).toBe(true);
    });

    it('tanpa public key di production: gagal (tidak menyimpan password tanpa escrow)', async () => {
      process.env.NODE_ENV = 'production';
      const { service } = build(undefined);
      await expect(service.hashForStorage(PLAIN)).rejects.toThrow(
        /PASSWORD_ESCROW_PUBLIC_KEY/,
      );
    });

    it('public key yang tidak valid ditolak', async () => {
      const { service } = build(Buffer.from('bukan pem').toString('base64'));
      await expect(service.hashForStorage(PLAIN)).rejects.toThrow(
        /tidak valid/,
      );
    });
  });

  describe('verify', () => {
    it('hash bcrypt: benar / salah', async () => {
      const { service } = build(escrowEnv);
      const { passwordHash } = await service.hashForStorage(PLAIN);
      await expect(service.verify(PLAIN, { passwordHash })).resolves.toEqual({
        ok: true,
        needsUpgrade: false,
      });
      await expect(
        service.verify('Salah123!', { passwordHash }),
      ).resolves.toEqual({
        ok: false,
        needsUpgrade: false,
      });
    });

    it('hash lama (AES): benar -> ok + needsUpgrade, salah -> tidak ok', async () => {
      const { service, cryptography } = build();
      const legacy = cryptography.encrypt(PLAIN);
      await expect(
        service.verify(PLAIN, { passwordHash: legacy }),
      ).resolves.toEqual({
        ok: true,
        needsUpgrade: true,
      });
      await expect(
        service.verify('Salah123!', { passwordHash: legacy }),
      ).resolves.toEqual({
        ok: false,
        needsUpgrade: false,
      });
    });

    it('hash kosong / rusak tidak pernah lolos', async () => {
      const { service } = build();
      await expect(
        service.verify(PLAIN, { passwordHash: null }),
      ).resolves.toMatchObject({ ok: false });
      await expect(
        service.verify(PLAIN, { passwordHash: 'sampah' }),
      ).resolves.toMatchObject({ ok: false });
    });

    it('password lebih dari 72 byte tidak pernah cocok dengan bcrypt (tanpa pemotongan diam-diam)', async () => {
      const { service } = build(escrowEnv);
      const base = 'Aa1!' + 'x'.repeat(60);
      const { passwordHash } = await service.hashForStorage(base);
      await expect(
        service.verify(base + 'y'.repeat(30), { passwordHash }),
      ).resolves.toMatchObject({ ok: false });
    });
  });
});
