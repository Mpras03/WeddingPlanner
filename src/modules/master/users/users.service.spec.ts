import { BadRequestException, ConflictException } from '@nestjs/common';
import { UsersService } from './users.service';

function build() {
  const userRepository = {
    findOne: jest.fn(),
    findAndCount: jest.fn(),
    create: jest.fn((value: any) => ({ ...value })),
    save: jest.fn((value: any) => Promise.resolve({ id: 10, ...value })),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    remove: jest.fn(),
  };
  const passwordService = {
    assertStrength: jest.fn(),
    hashForStorage: jest.fn().mockResolvedValue({
      passwordHash: '$2b$12$hash',
      passwordEncrypted: 'rsa-blob',
    }),
  };
  const service = new UsersService(
    userRepository as any,
    passwordService as any,
  );
  return { service, userRepository, passwordService };
}

describe('UsersService', () => {
  describe('create (admin)', () => {
    const dto = {
      fullname: 'Jane',
      email: 'Jane@Example.com',
      password: 'Passw0rd!x',
    } as any;

    it('password plaintext divalidasi kebijakan lalu disimpan sebagai bcrypt + escrow (bukan AES reversible)', async () => {
      const { service, userRepository, passwordService } = build();
      userRepository.findOne.mockResolvedValue(null);

      await service.create(dto);

      expect(passwordService.assertStrength).toHaveBeenCalledWith('Passw0rd!x');
      const created = userRepository.create.mock.calls[0][0];
      expect(created.passwordHash).toBe('$2b$12$hash');
      expect(created.passwordEncrypted).toBe('rsa-blob');
      expect(created.passwordChangedAt).toBeInstanceOf(Date);
      expect(created.email).toBe('jane@example.com');
    });

    it('akun buatan admin langsung terverifikasi emailnya (supaya bisa login)', async () => {
      const { service, userRepository } = build();
      userRepository.findOne.mockResolvedValue(null);
      await service.create(dto);
      expect(userRepository.create.mock.calls[0][0].isEmailVerified).toBe(true);
    });

    it('password lemah ditolak sebelum menyimpan', async () => {
      const { service, userRepository, passwordService } = build();
      userRepository.findOne.mockResolvedValue(null);
      passwordService.assertStrength.mockImplementation(() => {
        throw new BadRequestException('lemah');
      });
      await expect(service.create(dto)).rejects.toThrow(BadRequestException);
      expect(userRepository.save).not.toHaveBeenCalled();
    });

    it('email yang sudah ada ditolak', async () => {
      const { service, userRepository } = build();
      userRepository.findOne.mockResolvedValue({ id: 1 });
      await expect(service.create(dto)).rejects.toThrow(BadRequestException);
    });
  });

  describe('update', () => {
    it('ganti password: bcrypt + escrow + passwordChangedAt (mencabut sesi lama)', async () => {
      const { service, userRepository, passwordService } = build();
      userRepository.findOne.mockResolvedValue({
        id: 1,
        email: 'jane@example.com',
      });

      await service.update(1, { password: 'Baru12345!' });

      expect(passwordService.assertStrength).toHaveBeenCalledWith('Baru12345!');
      const saved = userRepository.save.mock.calls[0][0];
      expect(saved.passwordHash).toBe('$2b$12$hash');
      expect(saved.passwordEncrypted).toBe('rsa-blob');
      expect(saved.passwordChangedAt).toBeInstanceOf(Date);
    });

    it('tanpa password: kolom password tidak disentuh', async () => {
      const { service, userRepository, passwordService } = build();
      userRepository.findOne.mockResolvedValue({
        id: 1,
        email: 'jane@example.com',
        passwordHash: 'x',
      });

      await service.update(1, { fullname: 'Baru' });

      expect(passwordService.hashForStorage).not.toHaveBeenCalled();
      expect(userRepository.save.mock.calls[0][0].passwordHash).toBe('x');
    });

    it('email milik user lain ditolak', async () => {
      const { service, userRepository } = build();
      userRepository.findOne
        .mockResolvedValueOnce({ id: 1, email: 'jane@example.com' })
        .mockResolvedValueOnce({ id: 2 });
      await expect(
        service.update(1, { email: 'lain@example.com' } as any),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('password storage', () => {
    it('setPassword menandai passwordChangedAt (reset / ganti password)', async () => {
      const { service, userRepository } = build();
      await service.setPassword(1, {
        passwordHash: '$2b$h',
        passwordEncrypted: 'rsa',
      });
      expect(userRepository.update).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          passwordHash: '$2b$h',
          passwordEncrypted: 'rsa',
          passwordChangedAt: expect.any(Date),
        }),
      );
    });

    it('upgradePasswordStorage (lazy migration) TIDAK menyentuh passwordChangedAt', async () => {
      const { service, userRepository } = build();
      await service.upgradePasswordStorage(1, {
        passwordHash: '$2b$h',
        passwordEncrypted: 'rsa',
      });
      const patch = userRepository.update.mock.calls[0][1];
      expect(patch.passwordHash).toBe('$2b$h');
      expect(patch).not.toHaveProperty('passwordChangedAt');
    });
  });

  it('findAuthState hanya memilih kolom yang dibutuhkan JwtStrategy', async () => {
    const { service, userRepository } = build();
    userRepository.findOne.mockResolvedValue({ id: 1 });
    await service.findAuthState(1);
    expect(userRepository.findOne).toHaveBeenCalledWith({
      where: { id: 1 },
      select: {
        id: true,
        active: true,
        deletedAt: true,
        passwordChangedAt: true,
      },
    });
  });
});
