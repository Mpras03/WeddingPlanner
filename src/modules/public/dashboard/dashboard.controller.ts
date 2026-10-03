import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { DashboardService } from './dashboard.service';
import { BudgetService } from './budget.service';
import { DashboardSummaryQueryDto } from './dto/dashboard-summary-query.dto';
import { JwtAuthGuard } from '../../master/auth/guards/jwt-auth.guard';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import {
  ApiGetDashboardSummary,
  ApiGetBudgetSummary,
} from './decorators/dashboard-swagger.decorator';

@ApiTags('Dashboard')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  @ResponseMessage('Success Get Dashboard Summary')
  @ApiGetDashboardSummary()
  getSummary(
    @Query() query: DashboardSummaryQueryDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.dashboardService.getSummary(query.role, user?.userId ?? null);
  }
}

@ApiTags('Budget')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('budget')
export class BudgetController {
  constructor(private readonly budgetService: BudgetService) {}

  @Get('summary')
  @ResponseMessage('Success Get Budget Summary')
  @ApiGetBudgetSummary()
  getSummary(@Req() request: Request) {
    const user = request.user as any;
    return this.budgetService.getSummaryForCaller(user?.userId ?? null);
  }
}
