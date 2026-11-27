import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserRole } from '../../modules/master/user-roles/entities/user-role.entity';
import { CustomerProfile } from '../../modules/master/customer-profile/entities/customer-profile.entity';
import { VendorProfile } from '../../modules/master/vendor-profile/entities/vendor-profile.entity';
import { appForbidden, AppErrorCode } from '../errors/app-error';

export interface CallerContext {
  userId: number | null;
  isAdmin: boolean;
  customerProfileId: number | null;
  vendorProfileId: number | null;
}

// Admin dikenali dari nama role (bukan id hardcode) supaya tidak bergantung urutan seed data.
// Pencocokan HARUS persis (case-insensitive) pada daftar ini — bukan regex /admin/ — supaya role bernama
// "Vendor Admin", "Administrator2", dst. tidak otomatis menjadi admin penuh.
export const ADMIN_ROLE_NAMES = ['admin', 'administrator'] as const;

export function isAdminRoleName(roleName: string | null | undefined): boolean {
  const normalized = (roleName ?? '').trim().toLowerCase();
  return (ADMIN_ROLE_NAMES as readonly string[]).includes(normalized);
}

// Satu tempat untuk menjawab "siapa caller ini" (admin? punya customer/vendor profile apa?) —
// dipakai untuk validasi ownership di orders, order-payments, order-messages, dashboard, dst.
@Injectable()
export class CallerContextService {
  constructor(
    @InjectRepository(UserRole)
    private readonly userRoleRepository: Repository<UserRole>,

    @InjectRepository(CustomerProfile)
    private readonly customerProfileRepository: Repository<CustomerProfile>,

    @InjectRepository(VendorProfile)
    private readonly vendorProfileRepository: Repository<VendorProfile>,
  ) {}

  async resolve(
    requestUserId: number | null | undefined,
  ): Promise<CallerContext> {
    if (requestUserId === null || requestUserId === undefined) {
      return {
        userId: null,
        isAdmin: false,
        customerProfileId: null,
        vendorProfileId: null,
      };
    }

    const userId = Number(requestUserId);

    const [userRoles, customer, vendor] = await Promise.all([
      this.userRoleRepository.find({
        where: { user: { id: userId } },
        relations: { role: true },
      }),
      this.customerProfileRepository.findOne({
        where: { user: { id: userId } },
      }),
      this.vendorProfileRepository.findOne({ where: { user: { id: userId } } }),
    ]);

    return {
      userId,
      isAdmin: userRoles.some(
        (userRole) =>
          !!userRole.role && isAdminRoleName(userRole.role.roleName),
      ),
      customerProfileId: customer?.id ?? null,
      vendorProfileId: vendor?.id ?? null,
    };
  }

  async assertAdmin(
    requestUserId: number | null | undefined,
  ): Promise<CallerContext> {
    const context = await this.resolve(requestUserId);
    if (!context.isAdmin) {
      throw appForbidden(
        'Aksi ini hanya dapat dilakukan oleh admin',
        AppErrorCode.ADMIN_ONLY,
      );
    }
    return context;
  }

  // Untuk data yang melekat ke satu user (akun, kontak, rekening, dokumen, customer profile):
  // hanya pemiliknya sendiri atau admin yang boleh membaca/mengubah.
  async assertSelfOrAdmin(
    targetUserId: number | string | null | undefined,
    requestUserId: number | null | undefined,
    message = 'Anda tidak berhak mengakses data milik user lain',
  ): Promise<CallerContext> {
    const context = await this.resolve(requestUserId);
    const isSelf =
      context.userId !== null &&
      targetUserId !== null &&
      targetUserId !== undefined &&
      Number(targetUserId) === context.userId;
    if (!isSelf && !context.isAdmin) {
      throw appForbidden(message);
    }
    return context;
  }
}
