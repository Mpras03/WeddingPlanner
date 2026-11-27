import { BadRequestException } from '@nestjs/common';
import { CryptographyService } from './cryptography.service';

describe('CryptographyService', () => {
  let service: CryptographyService;

  beforeEach(() => {
    process.env.CRYPTO_SECRET_KEY = 'unit-test-crypto-secret-0123456789-abcdef';
    service = new CryptographyService();
  });

  it('encrypt lalu decrypt mengembalikan plaintext asli', () => {
    const cipherText = service.encrypt('rahasia');
    expect(cipherText).toMatch(/^[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
    expect(service.decrypt(cipherText)).toBe('rahasia');
  });

  it('IV acak: plaintext sama menghasilkan cipherText berbeda', () => {
    expect(service.encrypt('rahasia')).not.toBe(service.encrypt('rahasia'));
  });

  it('decrypt menolak cipherText rusak', () => {
    expect(() => service.decrypt('bukan-cipher')).toThrow(BadRequestException);
    expect(() => service.decrypt('abc:def')).toThrow(BadRequestException);
  });

  it('gagal dibuat bila CRYPTO_SECRET_KEY tidak ada', () => {
    delete process.env.CRYPTO_SECRET_KEY;
    expect(() => new CryptographyService()).toThrow();
  });
});
