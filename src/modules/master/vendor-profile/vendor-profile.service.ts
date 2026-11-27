import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, ILike, Repository } from 'typeorm';
import { VendorProfile } from './entities/vendor-profile.entity';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../user-roles/entities/user-role.entity';
import { CreateVendorProfileDto } from './dto/create-vendor-profile.dto';
import { UpdateVendorProfileDto } from './dto/update-vendor-profile.dto';
import { FindAllVendorProfileDto } from './dto/find-all-vendor-profile.dto';
import { SaveVendorProfileDto } from './dto/save-vendor-profile.dto';
import { RejectVendorProfileDto } from './dto/reject-vendor-profile.dto';
import { Status } from '../../../common/enums/status.enum';
import { ContactsService } from '../contacts/contacts.service';
import { BankAccountsService } from '../bank-accounts/bank-accounts.service';
import { VerificationDocumentsService } from '../verification-documents/verification-documents.service';
import { AttachmentService } from '../attachment/attachment.service';
import {
  assertValidUploads,
  IMAGE_MIME_TYPES,
  IMAGE_OR_PDF_MIME_TYPES,
} from '../../../common/upload/upload-validation';
import { NotificationsService } from '../../public/notifications/notifications.service';
import { NotificationType } from '../../public/notifications/notification-type.enum';
import { NotificationActionUrl } from '../../public/notifications/notification-action-url';
import { VendorProduct } from '../vendor-products/entities/vendor-product.entity';
import { VendorProductStatus } from '../vendor-products/vendor-product-status.enum';
import { VendorProductReview } from '../../public/vendor-product-reviews/entities/vendor-product-review.entity';
import { Order } from '../../public/orders/entities/order.entity';
import { OrderStatus } from '../../public/orders/order-status.enum';
import {
  ADMIN_ROLE_NAMES,
  CallerContextService,
} from '../../../common/auth/caller-context.service';
import {
  AppErrorCode,
  appForbidden,
  appNotFound,
} from '../../../common/errors/app-error';

export interface SaveVendorProfileFiles {
  portfolioImages?: Express.Multer.File[];
  verificationDocumentFiles?: Express.Multer.File[];
}

const PORTFOLIO_ATTACHMENT_CATEGORY = 'portfolio';
const LOGO_ATTACHMENT_CATEGORY = 'logo';
const VENDOR_PROFILE_REFERENCE_TABLE = 'vendor_profiles';
const VERIFICATION_DOCUMENT_REFERENCE_TABLE = 'verification_documents';
const VERIFICATION_DOCUMENT_ATTACHMENT_CATEGORY = 'verification_document';

@Injectable()
export class VendorProfileService {
  private readonly logger = new Logger(VendorProfileService.name);

  constructor(
    @InjectRepository(VendorProfile)
    private readonly vendorProfileRepository: Repository<VendorProfile>,

    @InjectRepository(User)
    private readonly userRepository: Repository<User>,

    @InjectRepository(UserRole)
    private readonly userRoleRepository: Repository<UserRole>,

    @InjectDataSource()
    private readonly dataSource: DataSource,

    private readonly contactsService: ContactsService,
    private readonly bankAccountsService: BankAccountsService,
    private readonly verificationDocumentsService: VerificationDocumentsService,
    private readonly attachmentService: AttachmentService,
    private readonly notificationsService: NotificationsService,

    @InjectRepository(VendorProduct)
    private readonly vendorProductRepository: Repository<VendorProduct>,

    @InjectRepository(VendorProductReview)
    private readonly vendorProductReviewRepository: Repository<VendorProductReview>,

    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,

    private readonly callerContextService: CallerContextService,
  ) {}

  //=========================== GET ALL VENDOR PROFILE (PAGINATION, admin saja) ======================================
  async findAll(query: FindAllVendorProfileDto, requestUserId: number | null) {
    await this.callerContextService.assertAdmin(requestUserId);
    const { filter, pageNumber = 1, pageSize = 10 } = query;

    const [data, total] = await this.vendorProfileRepository.findAndCount({
      where: filter
        ? [
            { businessName: ILike(`%${filter}%`) },
            { ownerName: ILike(`%${filter}%`) },
            { city: ILike(`%${filter}%`) },
            { province: ILike(`%${filter}%`) },
          ]
        : {},
      relations: {
        user: true,
      },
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
  //========================================================================================

  //=========================== GET VENDOR PROFILE BY ID (+ contacts, bank accounts, verification documents, portfolio & logo attachment ids) ======================================
  // Berisi data sensitif (rekening, dokumen verifikasi) — hanya pemilik profile atau admin.
  // Untuk halaman toko publik gunakan getStore().
  async findOne(id: number, requestUserId: number | null) {
    const profile = await this.getProfileOrThrow(id);
    await this.assertOwnerOrAdmin(profile.user.id, requestUserId);
    return await this.buildAggregatedProfile(profile);
  }
  //========================================================================================

  //=========================== GET VENDOR PROFILE BY USER ID (+ contacts, bank accounts, verification documents, portfolio & logo attachment ids) ======================================
  async findByUserId(userId: number, requestUserId: number | null) {
    await this.assertOwnerOrAdmin(userId, requestUserId);
    return await this.getAggregatedProfile(userId);
  }
  //========================================================================================

  //=========================== GET PROFIL TOKO PUBLIK (aman untuk customer/vendor lain) ======================================
  // Hanya vendor aktif & VERIFIED. Tidak menyertakan rekening, dokumen verifikasi, email/telepon,
  // alamat lengkap, maupun data user. Produk & ulasan diambil terpisah lewat
  // GET /vendor-products?vendorId=&marketplace=true dan GET /vendor-product-reviews?vendorId=.
  async getStore(id: number) {
    const profile = await this.vendorProfileRepository.findOne({
      where: { id },
    });
    if (
      !profile ||
      !profile.active ||
      profile.status !== Number(Status.VERIFIED)
    ) {
      throw appNotFound(AppErrorCode.STORE_UNAVAILABLE, 'Toko tidak tersedia');
    }

    const [
      portfolioAttachments,
      logoAttachments,
      productCount,
      reviews,
      soldCount,
    ] = await Promise.all([
      this.attachmentService.findAll({
        referenceTable: VENDOR_PROFILE_REFERENCE_TABLE,
        referenceId: profile.id,
        category: PORTFOLIO_ATTACHMENT_CATEGORY,
        pageNumber: 1,
        pageSize: 100,
      }),
      this.attachmentService.findAll({
        referenceTable: VENDOR_PROFILE_REFERENCE_TABLE,
        referenceId: profile.id,
        category: LOGO_ATTACHMENT_CATEGORY,
        pageNumber: 1,
        pageSize: 1,
      }),
      this.vendorProductRepository.count({
        where: {
          vendor: { id: profile.id },
          active: true,
          status: VendorProductStatus.ACTIVE,
        },
      }),
      this.vendorProductReviewRepository.find({
        select: { id: true, rating: true },
        where: { vendor: { id: profile.id }, active: true },
      }),
      this.orderRepository.count({
        where: { vendor: { id: profile.id }, status: OrderStatus.COMPLETED },
      }),
    ]);

    const ratingBreakdown: Record<number, number> = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
    };
    for (const review of reviews) {
      if (ratingBreakdown[review.rating] !== undefined) {
        ratingBreakdown[review.rating] += 1;
      }
    }
    const reviewCount = reviews.length;
    const averageRating = reviewCount
      ? Number(
          (
            reviews.reduce((sum, review) => sum + review.rating, 0) /
            reviewCount
          ).toFixed(2),
        )
      : 0;

    return {
      id: profile.id,
      businessName: profile.businessName,
      description: profile.description,
      city: profile.city,
      province: profile.province,
      serviceArea: profile.serviceArea,
      categories: profile.categories ? profile.categories.split(',') : [],
      isVerified: profile.isVerified,
      logoUrl: profile.logoUrl,
      logoAttachmentId: logoAttachments.data[0]?.id ?? null,
      portfolioAttachmentIds: portfolioAttachments.data.map(
        (attachment) => attachment.id,
      ),
      joinedAt: profile.createdAt,
      stats: {
        productCount,
        averageRating,
        reviewCount,
        soldCount,
      },
      ratingBreakdown,
    };
  }
  //========================================================================================

  //=========================== CREATE VENDOR PROFILE ======================================
  // status / isVerified / active dari body HANYA dihormati untuk admin. Non-admin (customer yang membuat
  // profil sendiri, atau vendor yang menghapus profilnya lalu membuat ulang) selalu mulai sebagai DRAFT,
  // belum terverifikasi — verifikasi hanya lewat alur submit -> admin verify.
  async create(
    dto: CreateVendorProfileDto,
    requestUserId: number | null,
  ): Promise<VendorProfile> {
    const isAdmin = await this.assertOwnerOrAdminAndGetIsAdmin(
      dto.userId,
      requestUserId,
    );
    const user = await this.userRepository.findOne({
      where: { id: dto.userId },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const existing = await this.vendorProfileRepository.findOne({
      where: { user: { id: dto.userId } },
    });
    if (existing) {
      throw new ConflictException('User already has a vendor profile');
    }

    const profile = this.vendorProfileRepository.create({
      user,
      businessName: dto.businessName,
      ownerName: dto.ownerName,
      businessEmail: dto.businessEmail,
      businessPhone: dto.businessPhone,
      businessAddress: dto.businessAddress,
      city: dto.city,
      province: dto.province,
      latitude: dto.latitude,
      longitude: dto.longitude,
      description: dto.description,
      serviceArea: dto.serviceArea,
      logoUrl: dto.logoUrl,
      status: isAdmin ? dto.status : Status.DRAFT,
      isVerified: isAdmin ? (dto.isVerified ?? false) : false,
      active: isAdmin ? (dto.active ?? true) : true,
      createdAt: new Date(),
    });

    return await this.vendorProfileRepository.save(profile);
  }
  //========================================================================================

  //=========================== UPDATE VENDOR PROFILE (pure update, status tidak berubah) ======================================
  // Sama seperti saveOrSubmit (partial field assign + replace contacts + upsert rekening utama +
  // tambah dokumen verifikasi + replace/hapus portofolio), tapi tidak mengubah status dan tidak
  // melakukan upsert — profile harus sudah ada (dicari lewat :id).
  async update(
    id: number,
    dto: UpdateVendorProfileDto,
    files: SaveVendorProfileFiles,
    actorUserId: string | null,
  ) {
    const existingProfile = await this.getProfileOrThrow(id);
    const userId = existingProfile.user.id;
    const isAdmin = await this.assertOwnerOrAdminAndGetIsAdmin(
      userId,
      actorUserId !== null ? Number(actorUserId) : null,
    );

    // Vendor VERIFIED yang mengubah data yang menjadi dasar kepercayaan (rekening pencairan, nama bisnis,
    // dokumen verifikasi) wajib diverifikasi ulang admin — customer mentransfer ke rekening itu.
    // Perubahan oleh admin dianggap sudah ditinjau.
    const requiresReverification =
      !isAdmin &&
      existingProfile.status === Number(Status.VERIFIED) &&
      (await this.hasSensitiveChange(existingProfile, userId, dto, files));

    const { profile, verificationDocuments } =
      await this.dataSource.transaction(async (manager) => {
        const vendorProfileRepo = manager.getRepository(VendorProfile);
        const vendorProfile = await vendorProfileRepo.findOne({
          where: { id },
        });
        if (!vendorProfile) {
          throw new NotFoundException('Vendor profile not found');
        }

        const fields = {
          businessName: dto.businessName,
          ownerName: dto.ownerName,
          businessEmail: dto.businessEmail,
          businessPhone: dto.businessPhone,
          businessAddress: dto.businessAddress,
          city: dto.city,
          province: dto.province,
          latitude: dto.latitude,
          longitude: dto.longitude,
          description: dto.description,
          serviceArea: dto.serviceArea,
          logoUrl: dto.logoUrl,
          // active (aktif/nonaktif akun vendor) hanya boleh diubah admin; dari non-admin diabaikan
          // supaya vendor yang dinonaktifkan/di-suspend tidak bisa mengaktifkan dirinya sendiri.
          active: isAdmin ? dto.active : undefined,
          categories: dto.categories?.length
            ? dto.categories.join(',')
            : undefined,
        };

        Object.assign(
          vendorProfile,
          Object.fromEntries(
            Object.entries(fields).filter(([, value]) => value !== undefined),
          ),
        );
        if (requiresReverification) {
          vendorProfile.status = Status.PENDING_VERIFICATION;
          vendorProfile.isVerified = false;
          vendorProfile.rejectReason = null;
        }
        vendorProfile.updatedAt = new Date();

        const savedProfile = await vendorProfileRepo.save(vendorProfile);

        // Kontak hanya diganti kalau field contacts benar-benar dikirim — update yang cuma
        // mengganti portofolio/logo tidak boleh mengosongkan kontak yang sudah tersimpan.
        if (dto.contacts !== undefined) {
          await this.contactsService.replaceForUser(
            userId,
            dto.contacts,
            manager,
          );
        }

        if (dto.bankAccount) {
          await this.bankAccountsService.upsertPrimaryForUser(
            userId,
            dto.bankAccount,
            manager,
          );
        }

        const savedDocuments =
          await this.verificationDocumentsService.createManyForUser(
            userId,
            dto.verificationDocuments ?? [],
            manager,
          );

        return { profile: savedProfile, verificationDocuments: savedDocuments };
      });

    await this.replacePortfolioAttachments(
      profile.id,
      files.portfolioImages ?? [],
      actorUserId,
      dto.removePortfolioImages ?? false,
      dto.keepPortfolioAttachmentIds,
    );
    await this.attachVerificationDocumentFiles(
      verificationDocuments,
      files.verificationDocumentFiles ?? [],
      actorUserId,
    );

    if (requiresReverification) {
      await this.notifyAdminsOfVendorSubmission(profile);
    }

    return await this.getAggregatedProfile(userId);
  }
  //========================================================================================

  //=========================== DELETE VENDOR PROFILE ======================================
  async remove(id: number, requestUserId: number | null): Promise<void> {
    const profile = await this.getProfileOrThrow(id);
    await this.assertOwnerOrAdmin(profile.user.id, requestUserId);
    await this.vendorProfileRepository.remove(profile);
  }
  //========================================================================================

  //=========================== VERIFIKASI VENDOR (admin menyetujui) ======================================
  // Endpoint ini sengaja terpisah dari update() (yang murni self-service, tidak pernah mengubah
  // status) — mengikuti pola confirm/reject di OrdersService. Cuma valid dari PENDING_VERIFICATION.
  async verify(id: number, actorUserId: string | null) {
    await this.callerContextService.assertAdmin(
      actorUserId !== null ? Number(actorUserId) : null,
    );
    const profile = await this.getProfileOrThrow(id);

    if (profile.status !== Number(Status.PENDING_VERIFICATION)) {
      throw new ConflictException(
        'Vendor profile ini tidak sedang menunggu verifikasi',
      );
    }

    profile.status = Status.VERIFIED;
    profile.isVerified = true;
    profile.rejectReason = null;
    profile.updatedBy = actorUserId;
    profile.updatedAt = new Date();

    await this.vendorProfileRepository.save(profile);

    await this.notificationsService.notify({
      userId: profile.user.id,
      type: NotificationType.VENDOR_VERIFIED,
      title: 'Akun vendor terverifikasi',
      message: `Selamat, akun vendor "${profile.businessName}" Anda telah disetujui.`,
      referenceTable: 'vendor_profiles',
      referenceId: profile.id,
      actionUrl: NotificationActionUrl.vendorVerificationStatus(),
    });

    return await this.getAggregatedProfile(profile.user.id);
  }
  //========================================================================================

  //=========================== TOLAK VERIFIKASI VENDOR (admin menolak) ======================================
  async reject(
    id: number,
    dto: RejectVendorProfileDto,
    actorUserId: string | null,
  ) {
    await this.callerContextService.assertAdmin(
      actorUserId !== null ? Number(actorUserId) : null,
    );
    const profile = await this.getProfileOrThrow(id);

    if (profile.status !== Number(Status.PENDING_VERIFICATION)) {
      throw new ConflictException(
        'Vendor profile ini tidak sedang menunggu verifikasi',
      );
    }

    profile.status = Status.REJECTED;
    profile.isVerified = false;
    profile.rejectReason = dto.rejectReason;
    profile.updatedBy = actorUserId;
    profile.updatedAt = new Date();

    await this.vendorProfileRepository.save(profile);

    await this.notificationsService.notify({
      userId: profile.user.id,
      type: NotificationType.VENDOR_REJECTED,
      title: 'Verifikasi akun vendor ditolak',
      message: `Pengajuan verifikasi akun vendor "${profile.businessName}" ditolak: ${dto.rejectReason}`,
      referenceTable: 'vendor_profiles',
      referenceId: profile.id,
      actionUrl: NotificationActionUrl.vendorVerificationStatus(),
    });

    return await this.getAggregatedProfile(profile.user.id);
  }
  //========================================================================================

  //=========================== SAVE DRAFT VENDOR PROFILE (status selalu Draft) ======================================
  async saveDraft(
    dto: SaveVendorProfileDto,
    files: SaveVendorProfileFiles,
    actorUserId: string | null,
  ) {
    return await this.saveOrSubmit(dto, Status.DRAFT, files, actorUserId);
  }
  //========================================================================================

  //=========================== SUBMIT VENDOR PROFILE (status selalu Pending Verification) ======================================
  async submit(
    dto: SaveVendorProfileDto,
    files: SaveVendorProfileFiles,
    actorUserId: string | null,
  ) {
    return await this.saveOrSubmit(
      dto,
      Status.PENDING_VERIFICATION,
      files,
      actorUserId,
    );
  }
  //========================================================================================

  //============================ HELPER: ORKESTRASI SAVE DRAFT / SUBMIT ==============================
  // Menyimpan vendor_profiles + categories + logoUrl + status dalam satu transaksi, sekaligus
  // me-replace contacts, meng-upsert rekening utama, dan menambahkan dokumen verifikasi baru
  // (kontak/rekening ditaruh di module users sesuai aturan main). Upload file (portfolio image
  // & dokumen verifikasi) dilakukan setelah transaksi commit, karena AttachmentService menulis
  // file fisik ke storage di luar unit-of-work database — kegagalan upload tidak boleh
  // membatalkan data profile yang sudah berhasil tersimpan (sama seperti pola kirim OTP di RegisterService).
  private async saveOrSubmit(
    dto: SaveVendorProfileDto,
    status: Status,
    files: SaveVendorProfileFiles,
    actorUserId: string | null,
  ) {
    await this.assertOwnerOrAdmin(
      dto.userId,
      actorUserId !== null ? Number(actorUserId) : null,
    );
    // Validasi file sebelum transaksi supaya file tidak valid tidak meninggalkan profile setengah tersimpan.
    assertValidUploads(files.portfolioImages, {
      allowedMimeTypes: IMAGE_MIME_TYPES,
      label: 'Foto portofolio',
    });
    assertValidUploads(files.verificationDocumentFiles, {
      allowedMimeTypes: IMAGE_OR_PDF_MIME_TYPES,
      label: 'Dokumen verifikasi',
    });

    const { profile, verificationDocuments } =
      await this.dataSource.transaction(async (manager) => {
        const userRepo = manager.getRepository(User);
        const user = await userRepo.findOne({ where: { id: dto.userId } });
        if (!user) {
          throw new NotFoundException('User not found');
        }

        const vendorProfileRepo = manager.getRepository(VendorProfile);
        let vendorProfile = await vendorProfileRepo.findOne({
          where: { user: { id: dto.userId } },
        });

        const fields = {
          businessName: dto.businessName,
          ownerName: dto.ownerName,
          businessEmail: dto.businessEmail,
          businessPhone: dto.businessPhone,
          businessAddress: dto.businessAddress,
          city: dto.city,
          province: dto.province,
          latitude: dto.latitude,
          longitude: dto.longitude,
          description: dto.description,
          serviceArea: dto.serviceArea,
          logoUrl: dto.logoUrl,
          categories: dto.categories?.length
            ? dto.categories.join(',')
            : undefined,
        };

        if (!vendorProfile) {
          vendorProfile = vendorProfileRepo.create({
            user,
            ...fields,
            status,
            isVerified: false,
            active: true,
            createdAt: new Date(),
          });
        } else {
          Object.assign(
            vendorProfile,
            Object.fromEntries(
              Object.entries(fields).filter(([, value]) => value !== undefined),
            ),
          );
          vendorProfile.status = status;
          // Status tidak lagi VERIFIED (DRAFT / PENDING_VERIFICATION) -> tidak boleh tetap bertanda terverifikasi.
          vendorProfile.isVerified = false;
          vendorProfile.updatedAt = new Date();
        }

        const savedProfile = await vendorProfileRepo.save(vendorProfile);

        if (dto.contacts !== undefined) {
          await this.contactsService.replaceForUser(
            dto.userId,
            dto.contacts,
            manager,
          );
        }

        if (dto.bankAccount) {
          await this.bankAccountsService.upsertPrimaryForUser(
            dto.userId,
            dto.bankAccount,
            manager,
          );
        }

        const savedDocuments =
          await this.verificationDocumentsService.createManyForUser(
            dto.userId,
            dto.verificationDocuments ?? [],
            manager,
          );

        return { profile: savedProfile, verificationDocuments: savedDocuments };
      });

    await this.replacePortfolioAttachments(
      profile.id,
      files.portfolioImages ?? [],
      actorUserId,
      dto.removePortfolioImages ?? false,
      dto.keepPortfolioAttachmentIds,
    );
    await this.attachVerificationDocumentFiles(
      verificationDocuments,
      files.verificationDocumentFiles ?? [],
      actorUserId,
    );

    if (status === Status.PENDING_VERIFICATION) {
      await this.notifyAdminsOfVendorSubmission(profile);
    }

    return await this.getAggregatedProfile(dto.userId);
  }
  //========================================================================================

  //============================ HELPER: GANTI / HAPUS ATTACHMENT PORTOFOLIO ==============================
  // Dua mode:
  // 1. keepAttachmentIds dikirim (mode ganti sebagian): foto lama yang id-nya tidak ada di daftar
  //    dihapus, sisanya dipertahankan, dan file baru DITAMBAHKAN di urutan setelahnya.
  // 2. Tidak dikirim (perilaku lama): removeExisting=true tanpa file baru menghapus semua foto;
  //    kalau ada file baru, upload baru selalu menggantikan semua foto lama.
  private async replacePortfolioAttachments(
    vendorProfileId: number,
    files: Express.Multer.File[],
    actorUserId: string | null,
    removeExisting = false,
    keepAttachmentIds?: string[],
  ): Promise<void> {
    const partialMode = keepAttachmentIds !== undefined;
    if (!partialMode && !files.length && !removeExisting) {
      return;
    }

    const existing = await this.attachmentService.findAll({
      referenceTable: VENDOR_PROFILE_REFERENCE_TABLE,
      referenceId: vendorProfileId,
      category: PORTFOLIO_ATTACHMENT_CATEGORY,
      pageNumber: 1,
      pageSize: 100,
    });

    const keepIds = new Set((keepAttachmentIds ?? []).map(String));
    const toRemove = partialMode
      ? existing.data.filter(
          (attachment) => !keepIds.has(String(attachment.id)),
        )
      : existing.data;
    const keptCount = existing.data.length - toRemove.length;

    for (const attachment of toRemove) {
      try {
        await this.attachmentService.remove(attachment.id);
      } catch (error: any) {
        this.logger.warn(
          `Gagal menghapus attachment portofolio lama ${attachment.id}: ${error.message}`,
        );
      }
    }

    for (const [index, file] of files.entries()) {
      try {
        await this.attachmentService.create(
          file,
          {
            referenceTable: VENDOR_PROFILE_REFERENCE_TABLE,
            referenceId: vendorProfileId,
            category: PORTFOLIO_ATTACHMENT_CATEGORY,
            sortOrder: keptCount + index,
          },
          actorUserId,
        );
      } catch (error: any) {
        this.logger.warn(
          `Gagal upload gambar portofolio ke-${index}: ${error.message}`,
        );
      }
    }
  }
  //========================================================================================

  //============================ HELPER: LAMPIRKAN FILE DOKUMEN VERIFIKASI ==============================
  private async attachVerificationDocumentFiles(
    documents: { id: string }[],
    files: Express.Multer.File[],
    actorUserId: string | null,
  ): Promise<void> {
    for (const [index, file] of files.entries()) {
      const document = documents[index];
      if (!document) {
        continue;
      }
      try {
        await this.attachmentService.create(
          file,
          {
            referenceTable: VERIFICATION_DOCUMENT_REFERENCE_TABLE,
            referenceId: Number(document.id),
            category: VERIFICATION_DOCUMENT_ATTACHMENT_CATEGORY,
          },
          actorUserId,
        );
      } catch (error: any) {
        this.logger.warn(
          `Gagal upload file dokumen verifikasi ke-${index}: ${error.message}`,
        );
      }
    }
  }
  //========================================================================================

  //============================ HELPER: NOTIFIKASI SEMUA ADMIN SAAT VENDOR SUBMIT UNTUK VERIFIKASI ==============================
  private async notifyAdminsOfVendorSubmission(
    profile: VendorProfile,
  ): Promise<void> {
    // Admin dikenali dari nama role persis (sama seperti CallerContextService), bukan pola /admin/.
    // ILike tanpa wildcard = pencocokan penuh tanpa peka huruf besar/kecil.
    const adminUserRoles = await this.userRoleRepository.find({
      where: ADMIN_ROLE_NAMES.map((roleName) => ({
        role: { roleName: ILike(roleName) },
      })),
      relations: { user: true },
    });

    const adminUserIds = [
      ...new Set(adminUserRoles.map((userRole) => userRole.user.id)),
    ];
    for (const adminUserId of adminUserIds) {
      await this.notificationsService.notify({
        userId: adminUserId,
        type: NotificationType.VENDOR_VERIFICATION_SUBMITTED,
        title: 'Pengajuan verifikasi vendor baru',
        message: `Vendor "${profile.businessName}" mengajukan verifikasi akun dan perlu ditinjau.`,
        referenceTable: 'vendor_profiles',
        referenceId: profile.id,
        actionUrl: NotificationActionUrl.adminVendorVerification(profile.id),
      });
    }
  }
  //========================================================================================

  //============================ HELPER: AGREGASI PROFILE + CONTACTS + BANK ACCOUNTS + VERIFICATION DOCUMENTS + PORTFOLIO (by user id) ==============================
  private async getAggregatedProfile(userId: number) {
    const profile = await this.getProfileEntityByUserId(userId);
    return await this.buildAggregatedProfile(profile);
  }
  //========================================================================================

  //============================ HELPER: SUSUN PROFILE + CONTACTS + BANK ACCOUNTS + VERIFICATION DOCUMENTS + PORTFOLIO + LOGO ==============================
  // Attachment (portfolio, logo, & dokumen verifikasi) cuma dikirim sebagai id — file aslinya
  // di-load terpisah dari frontend lewat GET /attachments/:id/file (blob), bukan di-embed di sini.
  // Dipakai bersama oleh findOne (by id) dan findByUserId agar bentuk responsnya konsisten dan
  // sejalan dengan field yang diterima save-draft/submit (categories, contacts, bankAccount, verificationDocuments).
  private async buildAggregatedProfile(profile: VendorProfile) {
    const userId = profile.user.id;

    const [
      contacts,
      bankAccounts,
      verificationDocuments,
      portfolioAttachments,
      logoAttachments,
    ] = await Promise.all([
      this.contactsService.findAllByUser(userId, {
        pageNumber: 1,
        pageSize: 100,
      }),
      this.bankAccountsService.findAllByUser(userId, {
        pageNumber: 1,
        pageSize: 100,
      }),
      this.verificationDocumentsService.findAllByUser(userId, {
        pageNumber: 1,
        pageSize: 100,
      }),
      this.attachmentService.findAll({
        referenceTable: VENDOR_PROFILE_REFERENCE_TABLE,
        referenceId: profile.id,
        category: PORTFOLIO_ATTACHMENT_CATEGORY,
        pageNumber: 1,
        pageSize: 100,
      }),
      this.attachmentService.findAll({
        referenceTable: VENDOR_PROFILE_REFERENCE_TABLE,
        referenceId: profile.id,
        category: LOGO_ATTACHMENT_CATEGORY,
        pageNumber: 1,
        pageSize: 1,
      }),
    ]);

    const verificationDocumentsWithAttachment = await Promise.all(
      verificationDocuments.data.map(async (document) => {
        const documentAttachments = await this.attachmentService.findAll({
          referenceTable: VERIFICATION_DOCUMENT_REFERENCE_TABLE,
          referenceId: Number(document.id),
          category: VERIFICATION_DOCUMENT_ATTACHMENT_CATEGORY,
          pageNumber: 1,
          pageSize: 1,
        });

        return {
          ...document,
          attachmentId: documentAttachments.data[0]?.id ?? null,
        };
      }),
    );

    return {
      ...profile,
      categories: profile.categories ? profile.categories.split(',') : [],
      contacts: contacts.data,
      bankAccounts: bankAccounts.data,
      verificationDocuments: verificationDocumentsWithAttachment,
      portfolioAttachmentIds: portfolioAttachments.data.map(
        (attachment) => attachment.id,
      ),
      logoAttachmentId: logoAttachments.data[0]?.id ?? null,
    };
  }
  //========================================================================================

  //============================ HELPER: PASTIKAN CALLER PEMILIK PROFILE ATAU ADMIN ==============================
  private async assertOwnerOrAdmin(
    profileUserId: number,
    requestUserId: number | null,
  ): Promise<void> {
    if (
      requestUserId !== null &&
      Number(profileUserId) === Number(requestUserId)
    ) {
      return;
    }
    const caller = await this.callerContextService.resolve(requestUserId);
    if (!caller.isAdmin) {
      throw appForbidden(
        'Anda tidak berhak mengakses atau mengubah vendor profile ini',
      );
    }
  }

  // Seperti assertOwnerOrAdmin, tapi mengembalikan true bila caller admin — dipakai di create/update untuk
  // membedakan field yang hanya boleh diubah admin (status, isVerified, active).
  private async assertOwnerOrAdminAndGetIsAdmin(
    profileUserId: number,
    requestUserId: number | null,
  ): Promise<boolean> {
    const caller = await this.callerContextService.resolve(requestUserId);
    const isOwner =
      requestUserId !== null && Number(profileUserId) === Number(requestUserId);
    if (!isOwner && !caller?.isAdmin) {
      throw appForbidden(
        'Anda tidak berhak mengakses atau mengubah vendor profile ini',
      );
    }
    return !!caller?.isAdmin;
  }

  //============================ HELPER: DETEKSI PERUBAHAN SENSITIF (rekening, nama bisnis, dokumen) ==============================
  private async hasSensitiveChange(
    profile: VendorProfile,
    userId: number,
    dto: UpdateVendorProfileDto,
    files: SaveVendorProfileFiles,
  ): Promise<boolean> {
    if (
      dto.businessName !== undefined &&
      dto.businessName.trim() !== (profile.businessName ?? '').trim()
    ) {
      return true;
    }

    if (
      dto.verificationDocuments?.length ||
      files.verificationDocumentFiles?.length
    ) {
      return true;
    }

    if (dto.bankAccount) {
      const existing = await this.bankAccountsService.findAllByUser(userId, {
        pageNumber: 1,
        pageSize: 100,
      });
      const primary = existing?.data?.[0];
      const same =
        !!primary &&
        primary.bankName === dto.bankAccount.bankName &&
        primary.accountNumber === dto.bankAccount.accountNumber &&
        primary.accountHolderName === dto.bankAccount.accountHolderName;
      return !same;
    }

    return false;
  }
  //========================================================================================
  //========================================================================================

  private async getProfileEntityByUserId(
    userId: number,
  ): Promise<VendorProfile> {
    const profile = await this.vendorProfileRepository.findOne({
      where: { user: { id: userId } },
      relations: { user: true },
    });

    if (!profile) {
      throw new NotFoundException('Vendor profile not found for this user');
    }

    return profile;
  }

  private async getProfileOrThrow(id: number): Promise<VendorProfile> {
    const profile = await this.vendorProfileRepository.findOne({
      where: { id },
      relations: { user: true },
    });

    if (!profile) {
      throw new NotFoundException('Vendor profile not found');
    }

    return profile;
  }
}
