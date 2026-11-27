import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Brackets,
  EntityManager,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { VendorProduct } from './entities/vendor-product.entity';
import { VendorProfile } from '../vendor-profile/entities/vendor-profile.entity';
import { Order } from '../../public/orders/entities/order.entity';
import {
  DATE_LOCKING_ORDER_STATUSES,
  OrderStatus,
  PENDING_PAYMENT_HOLD_HOURS,
} from '../../public/orders/order-status.enum';
import { OrderPaymentStatus } from '../../public/order-payments/order-payment.enum';
import { VendorProductReview } from '../../public/vendor-product-reviews/entities/vendor-product-review.entity';
import { CreateVendorProductDto } from './dto/create-vendor-product.dto';
import { UpdateVendorProductDto } from './dto/update-vendor-product.dto';
import {
  FindAllVendorProductDto,
  VendorProductSortBy,
} from './dto/find-all-vendor-product.dto';
import { AttachmentService } from '../attachment/attachment.service';
import { VendorProductStatus } from './vendor-product-status.enum';
import { Status } from '../../../common/enums/status.enum';
import { CallerContextService } from '../../../common/auth/caller-context.service';
import { toPublicVendor } from '../vendor-profile/vendor-public.mapper';
import { AppErrorCode, appForbidden } from '../../../common/errors/app-error';

export interface VendorProductFiles {
  images?: Express.Multer.File[];
}

export type AvailabilityReason =
  | 'DATE_FULL'
  | 'PAST_DATE'
  | 'PRODUCT_UNAVAILABLE';

export interface AvailabilityResult {
  vendorProductId: string;
  eventDate: string;
  available: boolean;
  capacity: number;
  bookedCount: number;
  remaining: number;
  reason: AvailabilityReason | null;
  message: string;
}

const VENDOR_PRODUCT_REFERENCE_TABLE = 'vendor_products';
const PRODUCT_IMAGE_ATTACHMENT_CATEGORY = 'product_image';

const AVERAGE_RATING_SUBQUERY = `(SELECT COALESCE(AVG(r.rating), 0) FROM public.vendor_product_reviews r WHERE r.vendor_product_id = product.id AND r.active = true)`;
const SOLD_COUNT_SUBQUERY = `(SELECT COUNT(*) FROM public.orders o WHERE o.vendor_product_id = product.id AND o.status = '${OrderStatus.COMPLETED}')`;

// "Hari ini" mengikuti timezone proses (main.ts memaksa TZ=Asia/Jakarta), format YYYY-MM-DD.
export function todayDateString(now: Date = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// Value/label kategori dibandingkan tanpa peka huruf besar/kecil dan "_"/"-" dianggap spasi —
// sama seperti categoryMatches() di MarketplaceExplorer frontend.
function normalizeCategory(value: string): string {
  return value.trim().toLowerCase().replace(/[_-]+/g, ' ');
}

@Injectable()
export class VendorProductsService {
  private readonly logger = new Logger(VendorProductsService.name);

  constructor(
    @InjectRepository(VendorProduct)
    private readonly vendorProductRepository: Repository<VendorProduct>,

    @InjectRepository(VendorProfile)
    private readonly vendorProfileRepository: Repository<VendorProfile>,

    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,

    @InjectRepository(VendorProductReview)
    private readonly vendorProductReviewRepository: Repository<VendorProductReview>,

    private readonly attachmentService: AttachmentService,
    private readonly callerContextService: CallerContextService,
  ) {}

  //=========================== GET ALL VENDOR PRODUCT (PAGINATION + filter & sorting marketplace) ======================================
  // Semua filter & sorting dijalankan di database (bukan di client) supaya pagination tetap benar.
  // Sort rating/popular memakai subquery (rata-rata ulasan aktif / jumlah order COMPLETED).
  async findAll(query: FindAllVendorProductDto) {
    const {
      pageNumber = 1,
      pageSize = 10,
      sortBy = VendorProductSortBy.NEWEST,
    } = query;

    const qb = this.vendorProductRepository
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.vendor', 'vendor');

    this.applyFilters(qb, query);

    switch (sortBy) {
      case VendorProductSortBy.PRICE_ASC:
        qb.orderBy('product.price', 'ASC').addOrderBy('product.id', 'DESC');
        break;
      case VendorProductSortBy.PRICE_DESC:
        qb.orderBy('product.price', 'DESC').addOrderBy('product.id', 'DESC');
        break;
      case VendorProductSortBy.RATING:
        qb.addSelect(AVERAGE_RATING_SUBQUERY, 'sort_rating')
          .orderBy('sort_rating', 'DESC')
          .addOrderBy('product.id', 'DESC');
        break;
      case VendorProductSortBy.POPULAR:
        qb.addSelect(SOLD_COUNT_SUBQUERY, 'sort_sold')
          .orderBy('sort_sold', 'DESC')
          .addOrderBy('product.id', 'DESC');
        break;
      default:
        qb.orderBy('product.id', 'DESC');
    }

    // Relasi vendor many-to-one (tidak menggandakan baris), jadi offset/limit aman dipakai dan
    // tetap kompatibel dengan ORDER BY alias subquery di atas.
    qb.offset((pageNumber - 1) * pageSize).limit(pageSize);

    const [data, total] = await qb.getManyAndCount();

    const aggregatedData = await Promise.all(
      data.map((product) => this.aggregateProduct(product)),
    );

    return {
      data: aggregatedData,
      total,
      pageNumber,
      pageSize,
    };
  }
  //========================================================================================

  //=========================== GET OPSI FILTER MARKETPLACE ======================================
  // Sumber dropdown lokasi & batas slider harga/kapasitas — dihitung dari produk yang tampil di marketplace.
  async getFilterOptions() {
    const qb = this.vendorProductRepository
      .createQueryBuilder('product')
      .leftJoin('product.vendor', 'vendor');
    this.applyMarketplaceScope(qb);

    const [range, areas] = await Promise.all([
      qb
        .clone()
        .select('MIN(product.price)', 'minPrice')
        .addSelect('MAX(product.price)', 'maxPrice')
        .addSelect('MAX(product.guestCapacity)', 'maxCapacity')
        .getRawOne<{
          minPrice: string | null;
          maxPrice: string | null;
          maxCapacity: string | null;
        }>(),
      qb
        .clone()
        .select('DISTINCT TRIM(product.serviceArea)', 'area')
        .andWhere("COALESCE(TRIM(product.serviceArea), '') <> ''")
        .getRawMany<{ area: string }>(),
    ]);

    const locations = [...new Set(areas.map((row) => row.area))].sort((a, b) =>
      a.localeCompare(b),
    );

    return {
      locations,
      priceRange: {
        min:
          range?.minPrice !== null && range?.minPrice !== undefined
            ? Number(range.minPrice)
            : 0,
        max:
          range?.maxPrice !== null && range?.maxPrice !== undefined
            ? Number(range.maxPrice)
            : 0,
      },
      maxCapacity:
        range?.maxCapacity !== null && range?.maxCapacity !== undefined
          ? Number(range.maxCapacity)
          : 0,
      sortOptions: Object.values(VendorProductSortBy),
    };
  }
  //========================================================================================

  //=========================== CEK KETERSEDIAAN PRODUK DI TANGGAL ACARA ======================================
  async checkAvailability(
    id: string,
    eventDate: string,
  ): Promise<AvailabilityResult> {
    const product = await this.getProductOrThrow(id);
    const capacity = product.maxOrdersPerDay ?? 1;

    const base = { vendorProductId: product.id, eventDate, capacity };

    if (!this.isProductOrderable(product)) {
      return {
        ...base,
        available: false,
        bookedCount: 0,
        remaining: 0,
        reason: 'PRODUCT_UNAVAILABLE',
        message: 'Produk ini sedang tidak tersedia untuk dipesan',
      };
    }

    if (eventDate < todayDateString()) {
      return {
        ...base,
        available: false,
        bookedCount: 0,
        remaining: 0,
        reason: 'PAST_DATE',
        message: 'Tanggal acara sudah lewat',
      };
    }

    const bookedCount = await this.countBookedOrders(product.id, eventDate);
    const remaining = Math.max(capacity - bookedCount, 0);
    const available = remaining > 0;

    return {
      ...base,
      available,
      bookedCount,
      remaining,
      reason: available ? null : 'DATE_FULL',
      message: available ? 'Vendor tersedia' : 'Tanggal sudah penuh',
    };
  }

  // Jumlah order yang menahan slot produk ini di tanggal tsb. Dipakai juga oleh OrdersService.create
  // di dalam transaksinya sendiri (lewat `manager`) setelah baris produk dikunci.
  async countBookedOrders(
    vendorProductId: string,
    eventDate: string,
    manager?: EntityManager,
  ): Promise<number> {
    const repo = manager ? manager.getRepository(Order) : this.orderRepository;
    const holdSince = new Date(
      Date.now() - PENDING_PAYMENT_HOLD_HOURS * 60 * 60 * 1000,
    );

    return await repo
      .createQueryBuilder('o')
      .innerJoin('o.vendorProduct', 'vp')
      .where('vp.id = :vendorProductId', { vendorProductId })
      .andWhere('o.eventDate = :eventDate', { eventDate })
      .andWhere('o.active = true')
      .andWhere(
        new Brackets((locked) => {
          locked
            .where('o.status IN (:...lockingStatuses)', {
              lockingStatuses: DATE_LOCKING_ORDER_STATUSES,
            })
            .orWhere(
              new Brackets((pending) => {
                pending
                  .where('o.status = :pendingStatus', {
                    pendingStatus: OrderStatus.PENDING_PAYMENT,
                  })
                  .andWhere(
                    new Brackets((fresh) => {
                      fresh
                        .where('o.createdAt >= :holdSince', { holdSince })
                        .orWhere(
                          'EXISTS (SELECT 1 FROM public.order_payments op WHERE op.order_id = o.id AND op.status = :waitingVerification)',
                          {
                            waitingVerification:
                              OrderPaymentStatus.WAITING_VERIFICATION,
                          },
                        );
                    }),
                  );
              }),
            );
        }),
      )
      .getCount();
  }

  // Produk bisa dipesan bila produk ACTIVE & active, dan vendornya aktif & VERIFIED.
  isProductOrderable(product: VendorProduct): boolean {
    return (
      product.active &&
      product.status === (VendorProductStatus.ACTIVE as string) &&
      !!product.vendor &&
      product.vendor.active &&
      product.vendor.status === Number(Status.VERIFIED)
    );
  }
  //========================================================================================

  //=========================== GET VENDOR PRODUCT BY ID (+ image attachment ids) ======================================
  async findOne(id: string) {
    const product = await this.getProductOrThrow(id);
    return await this.aggregateProduct(product);
  }
  //========================================================================================

  //=========================== CREATE VENDOR PRODUCT (+ upload gambar) ======================================
  // Vendor hanya boleh membuat produk untuk vendor profile miliknya sendiri (admin bebas).
  async create(
    dto: CreateVendorProductDto,
    files: VendorProductFiles,
    requestUserId: number | null,
  ) {
    const vendor = await this.vendorProfileRepository.findOne({
      where: { id: dto.vendorId },
    });
    if (!vendor) {
      throw new NotFoundException('Vendor profile not found');
    }
    await this.assertCanManage(vendor.id, requestUserId);

    const actorUserId = requestUserId !== null ? String(requestUserId) : null;

    const product = this.vendorProductRepository.create({
      vendor,
      category: dto.category,
      name: dto.name,
      description: dto.description,
      price: dto.price,
      minimumDp: dto.minimumDp,
      duration: dto.duration,
      guestCapacity: dto.guestCapacity,
      maxOrdersPerDay: dto.maxOrdersPerDay ?? 1,
      serviceArea: dto.serviceArea,
      terms: dto.terms,
      status: dto.status,
      active: dto.active ?? true,
      createdBy: actorUserId,
      createdAt: new Date(),
    });

    const saved = await this.vendorProductRepository.save(product);

    await this.replaceProductImages(saved.id, files.images ?? [], actorUserId);

    return await this.findOne(saved.id);
  }
  //========================================================================================

  //=========================== UPDATE VENDOR PRODUCT (+ ganti gambar) ======================================
  async update(
    id: string,
    dto: UpdateVendorProductDto,
    files: VendorProductFiles,
    requestUserId: number | null,
  ) {
    const product = await this.getProductOrThrow(id);
    await this.assertCanManage(product.vendor.id, requestUserId);

    const actorUserId = requestUserId !== null ? String(requestUserId) : null;

    const fields = {
      category: dto.category,
      name: dto.name,
      description: dto.description,
      price: dto.price,
      minimumDp: dto.minimumDp,
      duration: dto.duration,
      guestCapacity: dto.guestCapacity,
      maxOrdersPerDay: dto.maxOrdersPerDay,
      serviceArea: dto.serviceArea,
      terms: dto.terms,
      status: dto.status,
      active: dto.active,
    };

    Object.assign(
      product,
      Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
      ),
    );
    product.modifiedBy = actorUserId;
    product.modifiedAt = new Date();

    await this.vendorProductRepository.save(product);

    await this.replaceProductImages(
      product.id,
      files.images ?? [],
      actorUserId,
    );

    return await this.findOne(product.id);
  }
  //========================================================================================

  //=========================== DELETE VENDOR PRODUCT ======================================
  // Produk yang sudah punya riwayat pemesanan tidak boleh dihapus — harga/data produk di order
  // sudah di-snapshot, tapi baris vendor_products-nya sendiri harus tetap ada (juga dijaga oleh
  // FK orders.vendor_product_id di database, tapi dicek lebih dulu di sini supaya errornya jelas).
  async remove(id: string, requestUserId: number | null): Promise<void> {
    const product = await this.getProductOrThrow(id);
    await this.assertCanManage(product.vendor.id, requestUserId);

    const orderCount = await this.orderRepository.count({
      where: { vendorProduct: { id } },
    });
    if (orderCount > 0) {
      throw new ConflictException(
        'Produk ini tidak dapat dihapus karena sudah memiliki riwayat pemesanan',
      );
    }

    await this.vendorProductRepository.remove(product);
  }
  //========================================================================================

  //============================ HELPER: FILTER QUERY LIST PRODUK ==============================
  private applyFilters(
    qb: SelectQueryBuilder<VendorProduct>,
    query: FindAllVendorProductDto,
  ): void {
    const {
      filter,
      vendorId,
      status,
      category,
      location,
      minPrice,
      maxPrice,
      minCapacity,
      marketplace,
    } = query;

    if (marketplace) {
      this.applyMarketplaceScope(qb);
    }

    if (filter?.trim()) {
      qb.andWhere(
        new Brackets((keyword) => {
          keyword
            .where('product.name ILIKE :keyword')
            .orWhere('product.category ILIKE :keyword')
            .orWhere('product.description ILIKE :keyword')
            .orWhere('vendor.businessName ILIKE :keyword');
        }),
        { keyword: `%${filter.trim()}%` },
      );
    }

    if (vendorId) {
      qb.andWhere('vendor.id = :vendorId', { vendorId });
    }

    if (status) {
      qb.andWhere('product.status = :status', { status });
    }

    const categories = (category ?? '')
      .split(',')
      .map(normalizeCategory)
      .filter(Boolean);
    if (categories.length) {
      qb.andWhere(
        "REGEXP_REPLACE(LOWER(TRIM(product.category)), '[_-]+', ' ', 'g') IN (:...categories)",
        { categories },
      );
    }

    if (location?.trim()) {
      qb.andWhere(
        new Brackets((loc) => {
          loc
            .where('product.serviceArea ILIKE :location')
            .orWhere('vendor.city ILIKE :location')
            .orWhere('vendor.province ILIKE :location')
            .orWhere('vendor.serviceArea ILIKE :location');
        }),
        { location: `%${location.trim()}%` },
      );
    }

    if (minPrice !== undefined) {
      qb.andWhere('product.price >= :minPrice', { minPrice });
    }
    if (maxPrice !== undefined) {
      qb.andWhere('product.price <= :maxPrice', { maxPrice });
    }
    if (minCapacity !== undefined) {
      qb.andWhere('product.guestCapacity >= :minCapacity', { minCapacity });
    }
  }

  private applyMarketplaceScope(qb: SelectQueryBuilder<VendorProduct>): void {
    qb.andWhere('product.status = :marketplaceStatus', {
      marketplaceStatus: VendorProductStatus.ACTIVE,
    })
      .andWhere('product.active = true')
      .andWhere('vendor.active = true')
      .andWhere('vendor.status = :verifiedStatus', {
        verifiedStatus: Status.VERIFIED,
      });
  }
  //========================================================================================

  //============================ HELPER: PASTIKAN CALLER PEMILIK PRODUK (atau admin) ==============================
  private async assertCanManage(
    vendorProfileId: number,
    requestUserId: number | null,
  ): Promise<void> {
    const caller = await this.callerContextService.resolve(requestUserId);
    if (!caller.isAdmin && caller.vendorProfileId !== vendorProfileId) {
      throw appForbidden(
        'Anda hanya dapat mengelola produk milik toko Anda sendiri',
        AppErrorCode.FORBIDDEN_RESOURCE,
      );
    }
  }
  //========================================================================================

  //============================ HELPER: GANTI SEMUA GAMBAR PRODUK ==============================
  // Mengikuti pola replaceAvatarAttachment di customer-profile: attachment lama untuk kategori
  // ini dihapus, lalu semua file baru diupload lewat AttachmentService (generic, referenceTable/
  // referenceId/category) — bedanya di sini mendukung banyak gambar sekaligus (sama seperti
  // replacePortfolioAttachments di vendor-profile). Tidak mengubah apa pun kalau tidak ada file baru.
  private async replaceProductImages(
    vendorProductId: string,
    files: Express.Multer.File[],
    actorUserId: string | null,
  ): Promise<void> {
    if (!files.length) {
      return;
    }

    const existing = await this.attachmentService.findAll({
      referenceTable: VENDOR_PRODUCT_REFERENCE_TABLE,
      referenceId: Number(vendorProductId),
      category: PRODUCT_IMAGE_ATTACHMENT_CATEGORY,
      pageNumber: 1,
      pageSize: 100,
    });

    for (const attachment of existing.data) {
      try {
        await this.attachmentService.remove(attachment.id);
      } catch (error: any) {
        this.logger.warn(
          `Gagal menghapus gambar produk lama ${attachment.id}: ${error.message}`,
        );
      }
    }

    for (const [index, file] of files.entries()) {
      try {
        await this.attachmentService.create(
          file,
          {
            referenceTable: VENDOR_PRODUCT_REFERENCE_TABLE,
            referenceId: Number(vendorProductId),
            category: PRODUCT_IMAGE_ATTACHMENT_CATEGORY,
            sortOrder: index,
          },
          actorUserId,
        );
      } catch (error: any) {
        this.logger.warn(
          `Gagal upload gambar produk ke-${index}: ${error.message}`,
        );
      }
    }
  }
  //========================================================================================

  //============================ HELPER: SUSUN PRODUCT + IMAGE ATTACHMENT IDS + STATISTIK ULASAN/PENJUALAN ==============================
  // Attachment gambar produk cuma dikirim sebagai id — file aslinya di-load terpisah dari frontend
  // lewat GET /attachments/:id/file (blob), bukan di-embed di sini. averageRating/reviewCount cuma
  // dihitung dari ulasan yang active=true (ulasan yang dinonaktifkan/dimoderasi tidak ikut dihitung).
  // soldCount dihitung dari order berstatus COMPLETED untuk produk ini. Dipakai bersama oleh
  // findAll, findOne, create, dan update supaya bentuk responsnya selalu konsisten.
  private async aggregateProduct(product: VendorProduct) {
    const [images, activeReviews, soldCount] = await Promise.all([
      this.attachmentService.findAll({
        referenceTable: VENDOR_PRODUCT_REFERENCE_TABLE,
        referenceId: Number(product.id),
        category: PRODUCT_IMAGE_ATTACHMENT_CATEGORY,
        pageNumber: 1,
        pageSize: 100,
      }),
      this.vendorProductReviewRepository.find({
        where: { vendorProduct: { id: product.id }, active: true },
      }),
      this.orderRepository.count({
        where: {
          vendorProduct: { id: product.id },
          status: OrderStatus.COMPLETED,
        },
      }),
    ]);

    const reviewCount = activeReviews.length;
    const averageRating =
      reviewCount > 0
        ? Number(
            (
              activeReviews.reduce((sum, review) => sum + review.rating, 0) /
              reviewCount
            ).toFixed(2),
          )
        : 0;

    return {
      ...product,
      // hanya field publik vendor (tanpa email/telepon/alamat/koordinat/rejectReason/user)
      vendor: toPublicVendor(product.vendor),
      imageAttachmentIds: images.data.map((attachment) => attachment.id),
      averageRating,
      reviewCount,
      soldCount,
    };
  }
  //========================================================================================

  private async getProductOrThrow(id: string): Promise<VendorProduct> {
    const product = await this.vendorProductRepository.findOne({
      where: { id },
      relations: { vendor: true },
    });

    if (!product) {
      throw new NotFoundException('Vendor product not found');
    }

    return product;
  }
}
