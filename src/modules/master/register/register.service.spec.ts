import { BadRequestException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { ConfigService } from '@nestjs/config';
import { RegisterService } from './register.service';
import { PasswordService } from '../cryptography/password.service';
import { CryptographyService } from '../cryptography/cryptography.service';
import { User } from '../users/entities/user.entity';
import { Role } from '../roles/entities/role.entity';
import { UserRole } from '../user-roles/entities/user-role.entity';
import { CustomerProfile } from '../customer-profile/entities/customer-profile.entity';
import { VendorProfile } from '../vendor-profile/entities/vendor-profile.entity';

const PLAIN = 'Passw0rd!x';

// bcrypt cost 12 sengaja lambat; beri ruang saat suite dijalankan paralel di mesin yang sibuk.
jest.setTimeout(60_000);

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function build() {
  process.env.CRYPTO_SECRET_KEY = 'unit-test-crypto-secret-0123456789-abcdef';
  const passwordService = new PasswordService(
    new CryptographyService(),
    new ConfigService({
      PASSWORD_ESCROW_PUBLIC_KEY: Buffer.from(publicKey).toString('base64'),
    }),
  );

  const savedUsers: any[] = [];
  const repos = new Map<unknown, any>([
    [
      User,
      {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((value: any) => ({ ...value })),
        save: jest.fn((value: any) => {
          savedUsers.push(value);
          return Promise.resolve({ id: 7, ...value });
        }),
      },
    ],
    [Role, { findOne: jest.fn().mockResolvedValue({ id: 2 }) }],
    [UserRole, { create: jest.fn((v: any) => v), save: jest.fn() }],
    [
      CustomerProfile,
      {
        create: jest.fn((v: any) => v),
        save: jest.fn((v: any) => ({ id: 1, ...v })),
      },
    ],
    [
      VendorProfile,
      {
        create: jest.fn((v: any) => v),
        save: jest.fn((v: any) => ({ id: 1, ...v })),
      },
    ],
  ]);
  const manager = { getRepository: (entity: unknown) => repos.get(entity) };
  const dataSource = { transaction: jest.fn((cb: any) => cb(manager)) };
  const otpService = { sendOtp: jest.fn().mockResolvedValue(undefined) };
  const termsService = {
    recordAcceptance: jest.fn().mockResolvedValue(undefined),
  };

  const service = new RegisterService(
    dataSource as any,
    passwordService,
    otpService as any,
    termsService as any,
  );
  return { service, passwordService, savedUsers, dataSource, otpService };
}

const customerDto = (
  passwordService: PasswordService,
  password = PLAIN,
  confirm = PLAIN,
) =>
  ({
    fullname: 'Jane',
    email: 'Jane@Example.com',
    phoneNumber: '0811',
    password: passwordService.encryptTransport(password),
    confirmPassword: passwordService.encryptTransport(confirm),
    acceptedTerms: true,
    termsVersionId: 1,
  }) as any;

const meta = { ipAddress: '127.0.0.1', userAgent: 'jest' };

describe('RegisterService — penyimpanan password (C1)', () => {
  it('customer: password disimpan sebagai bcrypt + escrow RSA, BUKAN cipherText kiriman FE', async () => {
    const { service, passwordService, savedUsers } = build();
    const dto = customerDto(passwordService);

    await service.registerCustomer(dto, meta);

    const stored = savedUsers[0];
    expect(stored.passwordHash).not.toBe(dto.password);
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(await bcrypt.compare(PLAIN, stored.passwordHash)).toBe(true);
    expect(stored.passwordChangedAt).toBeInstanceOf(Date);

    // escrow bisa dibuka HANYA dengan private key milik pemilik sistem
    const escrowPlain = crypto
      .privateDecrypt(
        {
          key: privateKey,
          padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256',
        },
        Buffer.from(stored.passwordEncrypted, 'base64'),
      )
      .toString('utf8');
    expect(escrowPlain).toBe(PLAIN);
  });

  it('vendor: sama — bcrypt + escrow', async () => {
    const { service, passwordService, savedUsers } = build();
    await service.registerVendor(
      {
        ownerName: 'John',
        businessName: 'WO',
        email: 'vendor@example.com',
        businessPhone: '0811',
        businessAddress: 'Jl. A',
        password: passwordService.encryptTransport(PLAIN),
        confirmPassword: passwordService.encryptTransport(PLAIN),
        acceptedTerms: true,
        termsVersionId: 1,
      },
      meta,
    );
    expect(savedUsers[0].passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(typeof savedUsers[0].passwordEncrypted).toBe('string');
  });

  it('password lemah ditolak sebelum transaksi dimulai', async () => {
    const { service, passwordService, dataSource } = build();
    await expect(
      service.registerCustomer(
        customerDto(passwordService, 'lemahsaja', 'lemahsaja'),
        meta,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('konfirmasi tidak sama ditolak', async () => {
    const { service, passwordService, dataSource } = build();
    await expect(
      service.registerCustomer(
        customerDto(passwordService, PLAIN, 'Lain12345!'),
        meta,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('cipher AES lama / replay nilai password_hash ditolak', async () => {
    const { service, passwordService } = build();
    const legacy = new CryptographyService().encrypt(PLAIN);
    const dto = {
      ...customerDto(passwordService),
      password: legacy,
      confirmPassword: legacy,
    };
    await expect(service.registerCustomer(dto, meta)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('OTP registrasi tetap dikirim setelah transaksi', async () => {
    const { service, passwordService, otpService } = build();
    await service.registerCustomer(customerDto(passwordService), meta);
    expect(otpService.sendOtp).toHaveBeenCalledWith(
      7,
      'jane@example.com',
      'register',
    );
  });
});
