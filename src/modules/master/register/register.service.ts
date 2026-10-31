import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Role } from '../roles/entities/role.entity';
import { UserRole } from '../user-roles/entities/user-role.entity';
import { CustomerProfile } from '../customer-profile/entities/customer-profile.entity';
import { VendorProfile } from '../vendor-profile/entities/vendor-profile.entity';
import { CryptographyService } from '../cryptography/cryptography.service';
import { OtpService } from '../auth/otp/otp.service';
import { OtpPurpose } from '../auth/otp/otp-purpose.enum';
import { RegisterCustomerDto } from './dto/register-customer.dto';
import { RegisterVendorDto } from './dto/register-vendor.dto';
import { TermsService } from '../terms/terms.service';
import { TermsType } from '../terms/terms-type.enum';
import { RequestMeta } from '../terms/request-meta';

const ROLE_ID_CUSTOMER = 2;
const ROLE_ID_VENDOR = 3;

// minimal 8 karakter, minimal 1 huruf besar, minimal 1 angka, minimal 1 simbol
const PASSWORD_REGEX = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

@Injectable()
export class RegisterService {
  private readonly logger = new Logger(RegisterService.name);

  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly cryptographyService: CryptographyService,
    private readonly otpService: OtpService,
    private readonly termsService: TermsService,
  ) {}

  //=========================== REGISTER CUSTOMER ======================================
  async registerCustomer(dto: RegisterCustomerDto, meta: RequestMeta) {

    const plainPassword = this.decryptPassword(dto.password);
    const plainConfirmPassword = this.decryptPassword(dto.confirmPassword);

    this.validatePasswordMatch(plainPassword, plainConfirmPassword);
    this.validatePasswordStrength(plainPassword);

    const result = await this.dataSource.transaction(async (manager) => {

      await this.ensureEmailAndPhoneAvailable(manager, dto.email, dto.phoneNumber);

      // 1. buat user
      const userRepo = manager.getRepository(User);
      const user = userRepo.create({
        fullname: dto.fullname,
        email: dto.email.toLowerCase(),
        phoneNumber: dto.phoneNumber,
        passwordHash: dto.password, // cipherText asli, tidak perlu di-encrypt ulang
        active: true,
        createdAt: new Date(),
      });
      const savedUser = await userRepo.save(user);

      // 2. assign role Customer sebagai primary
      const role = await manager.getRepository(Role).findOne({
        where: { id: ROLE_ID_CUSTOMER },
      });
      if (!role) {
        throw new BadRequestException('Role Customer tidak ditemukan');
      }

      const userRole = manager.getRepository(UserRole).create({
        user: savedUser,
        role,
        isPrimary: true,
        createdAt: new Date(),
      });
      await manager.getRepository(UserRole).save(userRole);

      // 3. buat customer profile
      const profile = manager.getRepository(CustomerProfile).create({
        user: savedUser,
        fullName: dto.fullname,
        createdAt: new Date(),
      });
      const savedProfile = await manager.getRepository(CustomerProfile).save(profile);

      // 4. catat persetujuan S&K — satu transaksi dengan pembuatan akun, jadi tidak ada user tanpa bukti persetujuan
      await this.termsService.recordAcceptance(manager, savedUser.id, TermsType.CUSTOMER, dto.termsVersionId, meta);

      return {
        user: {
          id: savedUser.id,
          fullname: savedUser.fullname,
          email: savedUser.email,
        },
        profile: savedProfile,
      };
    });

    await this.sendRegistrationOtp(result.user.id, result.user.email);

    return result;
  }
  //========================================================================================

  //=========================== REGISTER VENDOR ======================================
  async registerVendor(dto: RegisterVendorDto, meta: RequestMeta) {

    const plainPassword = this.decryptPassword(dto.password);
    const plainConfirmPassword = this.decryptPassword(dto.confirmPassword);

    this.validatePasswordMatch(plainPassword, plainConfirmPassword);
    this.validatePasswordStrength(plainPassword);

    const result = await this.dataSource.transaction(async (manager) => {

      await this.ensureEmailAndPhoneAvailable(manager, dto.email, dto.businessPhone);

      // 1. buat user
      const userRepo = manager.getRepository(User);
      const user = userRepo.create({
        fullname: dto.ownerName,
        email: dto.email.toLowerCase(),
        phoneNumber: dto.businessPhone,
        passwordHash: dto.password, // cipherText asli, tidak perlu di-encrypt ulang
        active: true,
        createdAt: new Date(),
      });
      const savedUser = await userRepo.save(user);

      // 2. assign role Vendor sebagai primary
      const role = await manager.getRepository(Role).findOne({
        where: { id: ROLE_ID_VENDOR },
      });
      if (!role) {
        throw new BadRequestException('Role Vendor tidak ditemukan');
      }

      const userRole = manager.getRepository(UserRole).create({
        user: savedUser,
        role,
        isPrimary: true,
        createdAt: new Date(),
      });
      await manager.getRepository(UserRole).save(userRole);

      // 3. buat vendor profile
      const profile = manager.getRepository(VendorProfile).create({
        user: savedUser,
        businessName: dto.businessName,
        ownerName: dto.ownerName,
        businessEmail: dto.email.toLowerCase(),
        businessPhone: dto.businessPhone,
        businessAddress: dto.businessAddress,
        isVerified: false,
        active: true,
        createdAt: new Date(),
      });
      const savedProfile = await manager.getRepository(VendorProfile).save(profile);

      // 4. catat persetujuan S&K — satu transaksi dengan pembuatan akun, jadi tidak ada user tanpa bukti persetujuan
      await this.termsService.recordAcceptance(manager, savedUser.id, TermsType.VENDOR, dto.termsVersionId, meta);

      return {
        user: {
          id: savedUser.id,
          fullname: savedUser.fullname,
          email: savedUser.email,
        },
        profile: savedProfile,
      };
    });

    await this.sendRegistrationOtp(result.user.id, result.user.email);

    return result;
  }
  //========================================================================================

  //============================ HELPER: KIRIM OTP VERIFIKASI EMAIL SETELAH REGISTER ==============================
  private async sendRegistrationOtp(userId: number, email: string): Promise<void> {
    try {
      await this.otpService.sendOtp(userId, email, OtpPurpose.REGISTER);
    } catch (error: any) {
      // Kegagalan kirim OTP tidak boleh membatalkan registrasi yang sudah berhasil
      this.logger.warn(`Gagal membuat/mengirim OTP registrasi untuk user ${userId}: ${error.message}`);
    }
  }
  //========================================================================================

  //============================ HELPER: DECRYPT PASSWORD DARI FRONTEND ==============================
  private decryptPassword(cipherText: string): string {
    try {
      return this.cryptographyService.decrypt(cipherText);
    } catch {
      throw new BadRequestException('Format password tidak valid');
    }
  }
  //========================================================================================

  //============================ HELPER: VALIDASI PASSWORD SAMA DENGAN KONFIRMASI ==============================
  private validatePasswordMatch(password: string, confirmPassword: string): void {
    if (password !== confirmPassword) {
      throw new BadRequestException('Password dan konfirmasi password tidak sama');
    }
  }
  //========================================================================================

  //============================ HELPER: VALIDASI KEKUATAN PASSWORD ==============================
  private validatePasswordStrength(password: string): void {
    if (!PASSWORD_REGEX.test(password)) {
      throw new BadRequestException(
        'Password minimal 8 karakter dan harus mengandung minimal 1 huruf besar, 1 angka, dan 1 simbol',
      );
    }
  }
  //========================================================================================

  //============================ HELPER: CEK EMAIL & NOMOR HP BELUM TERPAKAI ==============================
  private async ensureEmailAndPhoneAvailable(
    manager: EntityManager,
    email: string,
    phoneNumber: string,
  ): Promise<void> {

    const userRepo = manager.getRepository(User);

    const existingEmail = await userRepo.findOne({
      where: { email: email.toLowerCase() },
    });
    if (existingEmail) {
      throw new ConflictException('Email sudah terdaftar');
    }

    const existingPhone = await userRepo.findOne({
      where: { phoneNumber },
    });
    if (existingPhone) {
      throw new ConflictException('Nomor HP sudah terdaftar');
    }
  }
  //========================================================================================

}