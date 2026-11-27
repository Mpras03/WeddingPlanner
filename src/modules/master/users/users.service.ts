import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { FindAllUsersDto } from './dto/find-all-users.dto';
import {
  PasswordRecord,
  PasswordService,
} from '../cryptography/password.service';

// Status akun yang dibutuhkan JwtStrategy di setiap request (query ringan, hanya kolom ini).
export type UserAuthState = Pick<
  User,
  'id' | 'active' | 'deletedAt' | 'passwordChangedAt'
>;

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly passwordService: PasswordService,
  ) {}

  async findAll(query: FindAllUsersDto) {
    const { filter, pageNumber = 1, pageSize = 10 } = query;

    const [data, total] = await this.userRepository.findAndCount({
      where: filter
        ? [{ fullname: ILike(`%${filter}%`) }, { email: ILike(`%${filter}%`) }]
        : {},
      order: {
        id: 'ASC',
      },
      skip: (pageNumber - 1) * pageSize,
      take: pageSize,
    });

    return {
      data,
      total,
      pageNumber,
      pageSize,
    };
  }

  async findOne(id: number): Promise<User> {
    return await this.getUserOrThrow(id);
  }

  async findByEmail(email: string): Promise<User | null> {
    return await this.userRepository.findOne({
      where: {
        email: email.toLowerCase(),
      },
    });
  }

  // Dipakai JwtStrategy: status akun terkini (aktif/terhapus) & kapan password terakhir diganti.
  async findAuthState(id: number): Promise<UserAuthState | null> {
    return await this.userRepository.findOne({
      where: { id },
      select: {
        id: true,
        active: true,
        deletedAt: true,
        passwordChangedAt: true,
      },
    });
  }

  async create(dto: CreateUserDto): Promise<User> {
    const normalizedEmail = dto.email.toLowerCase();
    const existingUser = await this.findByEmail(normalizedEmail);
    if (existingUser) {
      throw new BadRequestException('Email already exists');
    }

    // Password plaintext dari admin: wajib lolos kebijakan password, disimpan sebagai bcrypt + escrow.
    this.passwordService.assertStrength(dto.password);
    const record = await this.passwordService.hashForStorage(dto.password);

    const user = this.userRepository.create({
      fullname: dto.fullname,
      email: normalizedEmail,
      phoneNumber: dto.phoneNumber,
      passwordHash: record.passwordHash,
      passwordEncrypted: record.passwordEncrypted,
      passwordChangedAt: new Date(),
      // Akun yang dibuat admin dianggap terverifikasi (admin yang menjamin emailnya); tanpa ini user
      // tidak bisa login karena login mensyaratkan email terverifikasi.
      isEmailVerified: true,
      active: dto.active ?? true,
      createdAt: new Date(),
    });

    return await this.userRepository.save(user);
  }

  async update(id: number, dto: UpdateUserDto): Promise<User> {
    const user = await this.getUserOrThrow(id);
    const normalizedEmail = dto.email ? dto.email.toLowerCase() : undefined;

    if (normalizedEmail && normalizedEmail !== user.email) {
      const existing = await this.findByEmail(normalizedEmail);
      if (existing) {
        throw new ConflictException('Email already exists');
      }
    }

    const { password, email, ...rest } = dto;
    Object.assign(user, rest);

    if (normalizedEmail) {
      user.email = normalizedEmail;
    }

    if (password) {
      this.passwordService.assertStrength(password);
      const record = await this.passwordService.hashForStorage(password);
      user.passwordHash = record.passwordHash;
      user.passwordEncrypted = record.passwordEncrypted;
      user.passwordChangedAt = new Date();
    }

    user.modifiedAt = new Date();

    return await this.userRepository.save(user);
  }

  async remove(id: number): Promise<void> {
    const user = await this.getUserOrThrow(id);
    await this.userRepository.remove(user);
  }

  async markEmailVerified(id: number): Promise<void> {
    await this.userRepository.update(id, {
      isEmailVerified: true,
      modifiedAt: new Date(),
    });
  }

  // Ganti password (reset / ganti oleh admin): menyimpan bcrypt + escrow dan menandai passwordChangedAt,
  // sehingga semua token yang diterbitkan sebelum saat ini otomatis tidak berlaku (JwtStrategy).
  async setPassword(id: number, record: PasswordRecord): Promise<void> {
    const now = new Date();
    await this.userRepository.update(id, {
      passwordHash: record.passwordHash,
      passwordEncrypted: record.passwordEncrypted,
      passwordChangedAt: now,
      modifiedAt: now,
    });
  }

  // Lazy migration hash lama (AES) -> bcrypt saat login berhasil. Password-nya tidak berubah,
  // jadi sesi yang ada TIDAK dicabut (passwordChangedAt tidak disentuh).
  async upgradePasswordStorage(
    id: number,
    record: PasswordRecord,
  ): Promise<void> {
    await this.userRepository.update(id, {
      passwordHash: record.passwordHash,
      passwordEncrypted: record.passwordEncrypted,
      modifiedAt: new Date(),
    });
  }

  private async getUserOrThrow(id: number): Promise<User> {
    const user = await this.userRepository.findOne({
      where: {
        id,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }
}
