import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LessThan } from 'typeorm';
import { JwtStrategy } from '../strategies/jwt.strategy';
import { TokenRevocationService } from './token-revocation.service';

describe('TokenRevocationService', () => {
  const execute = jest.fn().mockResolvedValue(undefined);
  const queryBuilder = {
    insert: jest.fn().mockReturnThis(),
    values: jest.fn().mockReturnThis(),
    orIgnore: jest.fn().mockReturnThis(),
    execute,
  };
  const repository = {
    createQueryBuilder: jest.fn(() => queryBuilder),
    delete: jest.fn().mockResolvedValue(undefined),
    exists: jest.fn(),
  };
  const service = new TokenRevocationService(repository as any);

  beforeEach(() => jest.clearAllMocks());

  it('menyimpan jti dengan waktu expired dari klaim exp dan idempotent', async () => {
    await service.revoke('jti-1', 7, 1_800_000_000);

    expect(queryBuilder.values).toHaveBeenCalledWith(
      expect.objectContaining({
        jti: 'jti-1',
        userId: 7,
        expiredAt: new Date(1_800_000_000 * 1000),
      }),
    );
    expect(queryBuilder.orIgnore).toHaveBeenCalled();
    expect(execute).toHaveBeenCalled();
  });

  it('membersihkan token yang sudah expired', async () => {
    await service.revoke('jti-1', 7, 1_800_000_000);

    expect(repository.delete).toHaveBeenCalledWith({
      expiredAt: LessThan(expect.any(Date)),
    });
  });

  it('isRevoked membaca dari repository', async () => {
    repository.exists.mockResolvedValueOnce(true);
    await expect(service.isRevoked('jti-1')).resolves.toBe(true);
    expect(repository.exists).toHaveBeenCalledWith({ where: { jti: 'jti-1' } });
  });
});

describe('JwtStrategy', () => {
  const config = {
    getOrThrow: () => 'test-secret',
  } as unknown as ConfigService;
  const revocation = { isRevoked: jest.fn() };
  const usersService = { findAuthState: jest.fn() };
  const strategy = new JwtStrategy(
    config,
    revocation as any,
    usersService as any,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    usersService.findAuthState.mockResolvedValue({
      id: 1,
      active: true,
      deletedAt: null,
      passwordChangedAt: null,
    });
  });

  it('menolak token tanpa jti (token lama)', async () => {
    await expect(strategy.validate({ sub: 1, exp: 1 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(revocation.isRevoked).not.toHaveBeenCalled();
  });

  it('menolak token yang sudah di-logout', async () => {
    revocation.isRevoked.mockResolvedValueOnce(true);
    await expect(
      strategy.validate({ sub: 1, jti: 'a', exp: 1 }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('menerima token aktif dan meneruskan jti serta exp', async () => {
    revocation.isRevoked.mockResolvedValueOnce(false);
    await expect(
      strategy.validate({ sub: 1, jti: 'a', exp: 99 }),
    ).resolves.toMatchObject({
      userId: 1,
      jti: 'a',
      exp: 99,
    });
  });

  // ============================ H2 / M9 ============================
  it('menolak token milik akun yang dinonaktifkan admin (H2)', async () => {
    revocation.isRevoked.mockResolvedValueOnce(false);
    usersService.findAuthState.mockResolvedValueOnce({
      id: 1,
      active: false,
      deletedAt: null,
      passwordChangedAt: null,
    });
    await expect(
      strategy.validate({ sub: 1, jti: 'a', exp: 99, iat: 10 }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('menolak token milik akun yang sudah dihapus (deletedAt)', async () => {
    revocation.isRevoked.mockResolvedValueOnce(false);
    usersService.findAuthState.mockResolvedValueOnce({
      id: 1,
      active: true,
      deletedAt: new Date(),
      passwordChangedAt: null,
    });
    await expect(
      strategy.validate({ sub: 1, jti: 'a', exp: 99, iat: 10 }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('menolak token milik user yang tidak ada lagi', async () => {
    revocation.isRevoked.mockResolvedValueOnce(false);
    usersService.findAuthState.mockResolvedValueOnce(null);
    await expect(
      strategy.validate({ sub: 1, jti: 'a', exp: 99, iat: 10 }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('menolak token yang diterbitkan SEBELUM password diganti (M9)', async () => {
    revocation.isRevoked.mockResolvedValueOnce(false);
    const changedAt = new Date('2026-11-27T10:00:00.000Z');
    usersService.findAuthState.mockResolvedValueOnce({
      id: 1,
      active: true,
      deletedAt: null,
      passwordChangedAt: changedAt,
    });
    const iat = Math.floor(changedAt.getTime() / 1000) - 60;
    await expect(
      strategy.validate({ sub: 1, jti: 'a', exp: 99, iat }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('menerima token yang diterbitkan setelah / pada detik yang sama dengan penggantian password', async () => {
    const changedAt = new Date('2026-11-27T10:00:00.500Z');
    const iat = Math.floor(changedAt.getTime() / 1000);
    revocation.isRevoked.mockResolvedValue(false);
    usersService.findAuthState.mockResolvedValue({
      id: 1,
      active: true,
      deletedAt: null,
      passwordChangedAt: changedAt,
    });
    await expect(
      strategy.validate({ sub: 1, jti: 'a', exp: 99, iat }),
    ).resolves.toMatchObject({ userId: 1 });
    await expect(
      strategy.validate({ sub: 1, jti: 'a', exp: 99, iat: iat + 5 }),
    ).resolves.toMatchObject({ userId: 1 });
  });

  it('JwtStrategy dikunci ke algoritma HS256', () => {
    // opsi verifikasi passport-jwt: token dengan alg lain (none / HS512 / RS256) ditolak
    expect((strategy as any)._verifOpts.algorithms).toEqual(['HS256']);
  });
});
