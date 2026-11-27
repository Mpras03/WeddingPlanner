import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WeddingPlan } from './entities/wedding-plan.entity';
import { CustomerProfile } from '../customer-profile/entities/customer-profile.entity';
import { UpsertWeddingPlanDto } from './dto/upsert-wedding-plan.dto';

@Injectable()
export class WeddingPlansService {
  constructor(
    @InjectRepository(WeddingPlan)
    private readonly weddingPlanRepository: Repository<WeddingPlan>,

    @InjectRepository(CustomerProfile)
    private readonly customerProfileRepository: Repository<CustomerProfile>,
  ) {}

  //=========================== GET RENCANA PERNIKAHAN MILIK CALLER (auto-create kalau belum ada) ======================================
  async findMine(requestUserId: number | null) {
    const customer = await this.getCustomerOrThrow(requestUserId);
    return await this.findOrCreate(customer, requestUserId);
  }
  //========================================================================================

  //=========================== SIMPAN PENGATURAN RENCANA PERNIKAHAN MILIK CALLER (upsert) ======================================
  async upsertMine(dto: UpsertWeddingPlanDto, requestUserId: number | null) {
    const customer = await this.getCustomerOrThrow(requestUserId);
    const plan = await this.findOrCreate(customer, requestUserId);

    const fields = {
      traditional: dto.traditional,
      outdoor: dto.outdoor,
      useWo: dto.useWo,
      autoReschedule: dto.autoReschedule,
    };

    Object.assign(
      plan,
      Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
      ),
    );
    plan.modifiedBy = requestUserId !== null ? String(requestUserId) : null;
    plan.modifiedAt = new Date();

    return await this.weddingPlanRepository.save(plan);
  }
  //========================================================================================

  //============================ HELPER: CARI RENCANA MILIK CUSTOMER, BUAT DEFAULT KALAU BELUM ADA ==============================
  private async findOrCreate(
    customer: CustomerProfile,
    requestUserId: number | null,
  ): Promise<WeddingPlan> {
    const existing = await this.weddingPlanRepository.findOne({
      where: { customer: { id: customer.id } },
    });
    if (existing) {
      return existing;
    }

    const plan = this.weddingPlanRepository.create({
      customer,
      traditional: false,
      outdoor: false,
      useWo: false,
      autoReschedule: true,
      active: true,
      createdBy: requestUserId !== null ? String(requestUserId) : null,
      createdAt: new Date(),
    });

    return await this.weddingPlanRepository.save(plan);
  }
  //========================================================================================

  private async getCustomerOrThrow(
    requestUserId: number | null,
  ): Promise<CustomerProfile> {
    if (requestUserId === null) {
      throw new NotFoundException('Customer profile not found for this user');
    }

    const customer = await this.customerProfileRepository.findOne({
      where: { user: { id: requestUserId } },
    });
    if (!customer) {
      throw new NotFoundException('Customer profile not found for this user');
    }

    return customer;
  }
}
