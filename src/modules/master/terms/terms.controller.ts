import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { TermsService } from './terms.service';
import { CreateTermsVersionDto } from './dto/create-terms-version.dto';
import { AcceptTermsDto } from './dto/accept-terms.dto';
import { FindAllTermsVersionDto } from './dto/find-all-terms-version.dto';
import { getRequestMeta } from './request-meta';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { AdminGuard } from '../../../common/auth/admin.guard';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import {
  ApiAcceptTerms,
  ApiActivateTermsVersion,
  ApiCreateTermsVersion,
  ApiFindActiveTerms,
  ApiFindAllTermsVersion,
  ApiFindOneTermsVersion,
  ApiMyTermsStatus,
} from './decorators/terms-swagger.decorator';

// Guard dipasang per route (bukan per controller) karena GET /terms/active/:type harus bisa
// diakses tanpa login dari halaman registrasi.
@ApiTags('Terms')
@Controller('terms')
export class TermsController {
  constructor(private readonly termsService: TermsService) {}

  @Get('active/:type')
  @ResponseMessage('Success Get Active Terms')
  @ApiFindActiveTerms()
  findActive(@Param('type') type: string) {
    return this.termsService.findActive(type);
  }

  @Get('me/status')
  @ApiBearerAuth('JWT')
  @UseGuards(JwtAuthGuard)
  @ResponseMessage('Success Get Terms Status')
  @ApiMyTermsStatus()
  getMyStatus(@Req() request: Request) {
    const user = request.user as AuthenticatedUser;
    return this.termsService.getMyStatus(user.userId);
  }

  @Post('accept')
  @ApiBearerAuth('JWT')
  @UseGuards(JwtAuthGuard)
  @ResponseMessage('Success Accept Terms')
  @ApiAcceptTerms()
  accept(@Body() dto: AcceptTermsDto, @Req() request: Request) {
    const user = request.user as AuthenticatedUser;
    return this.termsService.accept(user.userId, dto, getRequestMeta(request));
  }

  @Get()
  @ApiBearerAuth('JWT')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ResponseMessage('Success Get All Terms Version')
  @ApiFindAllTermsVersion()
  findAll(@Query() query: FindAllTermsVersionDto) {
    return this.termsService.findAll(query);
  }

  @Get(':id')
  @ApiBearerAuth('JWT')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ResponseMessage('Success Get Terms Version By Id')
  @ApiFindOneTermsVersion()
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.termsService.findOne(id);
  }

  @Post()
  @ApiBearerAuth('JWT')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ResponseMessage('Success Create Terms Version')
  @ApiCreateTermsVersion()
  create(@Body() dto: CreateTermsVersionDto, @Req() request: Request) {
    const user = request.user as AuthenticatedUser;
    return this.termsService.create(dto, user.userId);
  }

  @Put(':id/activate')
  @ApiBearerAuth('JWT')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ResponseMessage('Success Activate Terms Version')
  @ApiActivateTermsVersion()
  activate(@Param('id', ParseIntPipe) id: number) {
    return this.termsService.activate(id);
  }
}
