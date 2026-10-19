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

    expect(repository.delete).toHaveBeenCalledWith({ expiredAt: LessThan(expect.any(Date)) });
  });

  it('isRevoked membaca dari repository', async () => {
    repository.exists.mockResolvedValueOnce(true);
    await expect(service.isRevoked('jti-1')).resolves.toBe(true);
    expect(repository.exists).toHaveBeenCalledWith({ where: { jti: 'jti-1' } });
  });
});

describe('JwtStrategy', () => {
  const config = { getOrThrow: () => 'test-secret' } as unknown as ConfigService;
  const revocation = { isRevoked: jest.fn() };
  const strategy = new JwtStrategy(config, revocation as any);

  it('menolak token tanpa jti (token lama)', async () => {
    await expect(strategy.validate({ sub: 1, exp: 1 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(revocation.isRevoked).not.toHaveBeenCalled();
  });

  it('menolak token yang sudah di-logout', async () => {
    revocation.isRevoked.mockResolvedValueOnce(true);
    await expect(strategy.validate({ sub: 1, jti: 'a', exp: 1 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('menerima token aktif dan meneruskan jti serta exp', async () => {
    revocation.isRevoked.mockResolvedValueOnce(false);
    await expect(strategy.validate({ sub: 1, jti: 'a', exp: 99 })).resolves.toMatchObject({
      userId: 1,
      jti: 'a',
      exp: 99,
    });
  });
});
