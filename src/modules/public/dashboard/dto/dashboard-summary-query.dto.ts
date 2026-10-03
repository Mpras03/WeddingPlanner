import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

export enum DashboardRole {
  CUSTOMER = 'customer',
  VENDOR = 'vendor',
  ADMIN = 'admin',
}

export class DashboardSummaryQueryDto {
  @ApiPropertyOptional({
    description:
      'Paksa ringkasan untuk role tertentu (harus role yang dimiliki user). Tanpa parameter ini: admin → admin, punya vendor profile → vendor, selain itu customer.',
    enum: DashboardRole,
  })
  @IsOptional()
  @IsIn(Object.values(DashboardRole))
  role?: DashboardRole;
}
