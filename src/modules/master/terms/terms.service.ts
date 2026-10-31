import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { TermsVersion } from './entities/terms-version.entity';
import { UserTermsAcceptance } from './entities/user-terms-acceptance.entity';
import { TermsType } from './terms-type.enum';
import { hashTermsContent } from './terms-hash';
import { RequestMeta } from './request-meta';
import { CreateTermsVersionDto } from './dto/create-terms-version.dto';
import { AcceptTermsDto } from './dto/accept-terms.dto';
import { FindAllTermsVersionDto } from './dto/find-all-terms-version.dto';
import { CallerContextService } from '../../../common/auth/caller-context.service';
import {
  appBadRequest,
  appConflict,
  appNotFound,
  AppErrorCode,
} from '../../../common/errors/app-error';

const PG_UNIQUE_VIOLATION = '23505';

const OUTDATED_MESSAGE =
  'Syarat dan ketentuan telah diperbarui. Silakan baca dan setujui versi terbaru.';

@Injectable()
export class TermsService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,

    @InjectRepository(TermsVersion)
    private readonly termsVersionRepository: Repository<TermsVersion>,

    @InjectRepository(UserTermsAcceptance)
    private readonly acceptanceRepository: Repository<UserTermsAcceptance>,

    private readonly callerContextService: CallerContextService,
  ) {}

  //=========================== GET ACTIVE TERMS (PUBLIC) ======================================
  async findActive(type: string) {
    const termsType = this.parseTermsType(type);
    const version = await this.termsVersionRepository.findOne({
      where: { termsType, isActive: true },
    });
    if (!version) {
      throw appNotFound(
        AppErrorCode.TERMS_NOT_AVAILABLE,
        'Syarat dan ketentuan belum tersedia',
      );
    }
    return version;
  }
  //========================================================================================

  //=========================== GET ALL VERSION (ADMIN) ======================================
  // Tanpa kolom content supaya list tetap ringan; isi lengkap lewat GET /terms/:id.
  async findAll(query: FindAllTermsVersionDto) {
    const versions = await this.termsVersionRepository.find({
      select: {
        id: true,
        termsType: true,
        version: true,
        title: true,
        contentHash: true,
        effectiveAt: true,
        isActive: true,
        createdAt: true,
        createdBy: true,
      },
      where: query.termsType ? { termsType: query.termsType } : {},
      order: { termsType: 'ASC', createdAt: 'DESC' },
    });

    const counts = await this.acceptanceRepository
      .createQueryBuilder('acceptance')
      .select('acceptance.termsVersionId', 'termsVersionId')
      .addSelect('COUNT(*)', 'total')
      .groupBy('acceptance.termsVersionId')
      .getRawMany<{ termsVersionId: number; total: string }>();
    const countByVersion = new Map(
      counts.map((row) => [Number(row.termsVersionId), Number(row.total)]),
    );

    return versions.map((version) => ({
      ...version,
      acceptanceCount: countByVersion.get(version.id) ?? 0,
    }));
  }
  //========================================================================================

  //=========================== GET VERSION BY ID (ADMIN) ======================================
  async findOne(id: number) {
    const version = await this.termsVersionRepository.findOne({
      where: { id },
    });
    if (!version) {
      throw new NotFoundException('Versi syarat dan ketentuan tidak ditemukan');
    }
    return version;
  }
  //========================================================================================

  //=========================== CREATE VERSION (ADMIN) ======================================
  // Versi baru selalu dibuat sebagai baris baru; versi lama tidak pernah diedit supaya bukti
  // persetujuan user lama tetap menunjuk ke teks yang benar-benar mereka setujui.
  async create(dto: CreateTermsVersionDto, requestUserId: number) {
    const content = dto.content.map((block) => ({
      kind: block.kind,
      ...(block.text !== undefined ? { text: block.text } : {}),
      ...(block.rows !== undefined ? { rows: block.rows } : {}),
    }));

    try {
      return await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(TermsVersion);
        const version = repository.create({
          termsType: dto.termsType,
          version: dto.version,
          title: dto.title,
          content,
          contentHash: hashTermsContent(dto.title, content),
          effectiveAt: dto.effectiveAt ? new Date(dto.effectiveAt) : new Date(),
          isActive: false,
          createdAt: new Date(),
          createdBy: requestUserId,
        });
        const saved = await repository.save(version);

        if (dto.activate) {
          await this.switchActiveVersion(manager, saved);
          saved.isActive = true;
        }
        return saved;
      });
    } catch (error: any) {
      if (error?.code === PG_UNIQUE_VIOLATION) {
        throw appConflict(
          AppErrorCode.DUPLICATE_TERMS_VERSION,
          `Versi ${dto.version} untuk ${dto.termsType} sudah ada`,
        );
      }
      throw error;
    }
  }
  //========================================================================================

  //=========================== ACTIVATE VERSION (ADMIN) ======================================
  async activate(id: number) {
    return this.dataSource.transaction(async (manager) => {
      const version = await manager
        .getRepository(TermsVersion)
        .findOne({ where: { id } });
      if (!version) {
        throw new NotFoundException(
          'Versi syarat dan ketentuan tidak ditemukan',
        );
      }
      if (!version.isActive) {
        await this.switchActiveVersion(manager, version);
        version.isActive = true;
      }
      return version;
    });
  }
  //========================================================================================

  //=========================== STATUS PERSETUJUAN USER LOGIN ======================================
  // Versi aktif yang belum disetujui user; FE menampilkan modal persetujuan ulang bila tidak kosong.
  async getMyStatus(requestUserId: number) {
    const requiredTypes = await this.resolveRequiredTypes(requestUserId);
    const pending: TermsVersion[] = [];

    for (const termsType of requiredTypes) {
      const active = await this.termsVersionRepository.findOne({
        where: { termsType, isActive: true },
      });
      if (!active) continue;

      const accepted = await this.acceptanceRepository.exists({
        where: { userId: requestUserId, termsVersionId: active.id },
      });
      if (!accepted) pending.push(active);
    }

    return {
      requiresAcceptance: pending.length > 0,
      pending,
    };
  }
  //========================================================================================

  //=========================== SETUJUI VERSI TERBARU (USER LOGIN) ======================================
  async accept(requestUserId: number, dto: AcceptTermsDto, meta: RequestMeta) {
    const requiredTypes = await this.resolveRequiredTypes(requestUserId);

    return this.dataSource.transaction(async (manager) => {
      const version = await this.assertAcceptableVersion(
        manager,
        dto.termsVersionId,
        requiredTypes,
      );

      const existing = await manager
        .getRepository(UserTermsAcceptance)
        .findOne({
          where: { userId: requestUserId, termsVersionId: version.id },
        });
      if (existing) return existing;

      return this.insertAcceptance(manager, requestUserId, version.id, meta);
    });
  }
  //========================================================================================

  //=========================== DIPAKAI REGISTER (DALAM TRANSAKSI REGISTRASI) ======================================
  async recordAcceptance(
    manager: EntityManager,
    userId: number,
    termsType: TermsType,
    termsVersionId: number,
    meta: RequestMeta,
  ) {
    const version = await this.assertAcceptableVersion(
      manager,
      termsVersionId,
      [termsType],
    );
    return this.insertAcceptance(manager, userId, version.id, meta);
  }
  //========================================================================================

  //============================ HELPER: VERSI YANG DIKIRIM HARUS VERSI AKTIF ==============================
  private async assertAcceptableVersion(
    manager: EntityManager,
    termsVersionId: number,
    allowedTypes: TermsType[],
  ) {
    const version = await manager.getRepository(TermsVersion).findOne({
      where: { id: termsVersionId },
    });
    if (!version || !allowedTypes.includes(version.termsType)) {
      throw appBadRequest(
        AppErrorCode.TERMS_INVALID,
        'Syarat dan ketentuan yang disetujui tidak sesuai dengan jenis akun',
      );
    }
    if (!version.isActive) {
      throw appConflict(AppErrorCode.TERMS_OUTDATED, OUTDATED_MESSAGE);
    }
    return version;
  }
  //========================================================================================

  //============================ HELPER: INSERT LOG PERSETUJUAN ==============================
  private insertAcceptance(
    manager: EntityManager,
    userId: number,
    termsVersionId: number,
    meta: RequestMeta,
  ) {
    const repository = manager.getRepository(UserTermsAcceptance);
    return repository.save(
      repository.create({
        userId,
        termsVersionId,
        acceptedAt: new Date(),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      }),
    );
  }
  //========================================================================================

  //============================ HELPER: HANYA SATU VERSI AKTIF PER JENIS ==============================
  private async switchActiveVersion(
    manager: EntityManager,
    version: TermsVersion,
  ) {
    const repository = manager.getRepository(TermsVersion);
    await repository.update(
      { termsType: version.termsType, isActive: true },
      { isActive: false },
    );
    await repository.update({ id: version.id }, { isActive: true });
  }
  //========================================================================================

  //============================ HELPER: JENIS S&K YANG WAJIB DISETUJUI USER ==============================
  // Admin tidak terikat S&K pengguna/vendor; user dengan profile customer/vendor wajib
  // menyetujui S&K sesuai profile yang dimiliki.
  private async resolveRequiredTypes(
    requestUserId: number,
  ): Promise<TermsType[]> {
    const context = await this.callerContextService.resolve(requestUserId);
    if (context.isAdmin) return [];

    const types: TermsType[] = [];
    if (context.customerProfileId !== null) types.push(TermsType.CUSTOMER);
    if (context.vendorProfileId !== null) types.push(TermsType.VENDOR);
    return types;
  }
  //========================================================================================

  //============================ HELPER: PARSE JENIS S&K DARI URL ==============================
  private parseTermsType(type: string): TermsType {
    const termsType = type?.toUpperCase() as TermsType;
    if (!Object.values(TermsType).includes(termsType)) {
      throw appBadRequest(
        AppErrorCode.TERMS_INVALID,
        'Jenis syarat dan ketentuan harus customer atau vendor',
      );
    }
    return termsType;
  }
  //========================================================================================
}
