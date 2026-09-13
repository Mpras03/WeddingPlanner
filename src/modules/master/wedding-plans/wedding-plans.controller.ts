import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { WeddingPlansService } from './wedding-plans.service';
import { UpsertWeddingPlanDto } from './dto/upsert-wedding-plan.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import {
  ApiFindMyWeddingPlan,
  ApiUpsertMyWeddingPlan,
} from './decorators/wedding-plans-swagger.decorator';

@ApiTags('Wedding Plans')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('wedding-plans')
export class WeddingPlansController {

  constructor(
    private readonly weddingPlansService: WeddingPlansService,
  ) {}

  @Get()
  @ResponseMessage("Success Get My Wedding Plan")
  @ApiFindMyWeddingPlan()
  findMine(
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.weddingPlansService.findMine(user?.userId ?? null);
  }

  @Put()
  @ResponseMessage("Success Save My Wedding Plan")
  @ApiUpsertMyWeddingPlan()
  upsertMine(
    @Body() dto: UpsertWeddingPlanDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.weddingPlansService.upsertMine(dto, user?.userId ?? null);
  }

}
