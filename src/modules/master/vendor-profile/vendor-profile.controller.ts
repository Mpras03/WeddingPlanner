import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiBearerAuth, ApiConsumes } from '@nestjs/swagger';
import type { Request } from 'express';
import { VendorProfileService } from './vendor-profile.service';
import { CreateVendorProfileDto } from './dto/create-vendor-profile.dto';
import { UpdateVendorProfileDto } from './dto/update-vendor-profile.dto';
import { FindAllVendorProfileDto } from './dto/find-all-vendor-profile.dto';
import { SaveVendorProfileDto } from './dto/save-vendor-profile.dto';
import { RejectVendorProfileDto } from './dto/reject-vendor-profile.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { uploadLimits } from '../../../common/upload/upload-validation';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import {
  ApiGetAllVendorProfile,
  ApiGetVendorProfileById,
  ApiGetVendorProfileByUserId,
  ApiCreateVendorProfile,
  ApiUpdateVendorProfile,
  ApiDeleteVendorProfile,
  ApiSaveDraftVendorProfile,
  ApiSubmitVendorProfile,
  ApiVerifyVendorProfile,
  ApiRejectVendorProfile,
  ApiGetVendorStore,
} from './decorators/vendor-profile-swagger.decorator';

// Nama field file "verificationDocumentFiles" sengaja dibedakan dari field JSON metadata
// "verificationDocuments" karena multer tidak bisa menampung part teks dan file di field bernama sama.
const SAVE_VENDOR_PROFILE_FILE_FIELDS = FileFieldsInterceptor(
  [
    { name: 'portfolioImages', maxCount: 10 },
    { name: 'verificationDocumentFiles', maxCount: 10 },
  ],
  { limits: uploadLimits(20) },
);

@ApiTags('Vendor Profile')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('vendor-profile')
export class VendorProfileController {
  constructor(private readonly vendorProfileService: VendorProfileService) {}

  @Get()
  @ResponseMessage('Success Get All Vendor Profile')
  @ApiGetAllVendorProfile()
  findAll(@Query() query: FindAllVendorProfileDto, @Req() request: Request) {
    const user = request.user as any;
    return this.vendorProfileService.findAll(query, user?.userId ?? null);
  }

  @Get(':id/store')
  @ResponseMessage('Success Get Vendor Store')
  @ApiGetVendorStore()
  getStore(@Param('id', ParseIntPipe) id: number) {
    return this.vendorProfileService.getStore(id);
  }

  @Get(':id')
  @ResponseMessage('Success Get Vendor Profile By Id')
  @ApiGetVendorProfileById()
  findOne(@Param('id', ParseIntPipe) id: number, @Req() request: Request) {
    const user = request.user as any;
    return this.vendorProfileService.findOne(id, user?.userId ?? null);
  }

  @Get('user/:userId')
  @ResponseMessage('Success Get Vendor Profile By User Id')
  @ApiGetVendorProfileByUserId()
  findByUserId(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.vendorProfileService.findByUserId(userId, user?.userId ?? null);
  }

  @Post()
  @ResponseMessage('Success Create Vendor Profile')
  @ApiCreateVendorProfile()
  create(@Body() dto: CreateVendorProfileDto, @Req() request: Request) {
    const user = request.user as any;
    return this.vendorProfileService.create(dto, user?.userId ?? null);
  }

  @Post('save-draft')
  @ResponseMessage('Success Save Draft Vendor Profile')
  @UseInterceptors(SAVE_VENDOR_PROFILE_FILE_FIELDS)
  @ApiConsumes('multipart/form-data')
  @ApiSaveDraftVendorProfile()
  saveDraft(
    @Body() dto: SaveVendorProfileDto,
    @UploadedFiles()
    files: {
      portfolioImages?: Express.Multer.File[];
      verificationDocumentFiles?: Express.Multer.File[];
    },
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.vendorProfileService.saveDraft(
      dto,
      files ?? {},
      user?.userId ?? null,
    );
  }

  @Post('submit')
  @ResponseMessage('Success Submit Vendor Profile')
  @UseInterceptors(SAVE_VENDOR_PROFILE_FILE_FIELDS)
  @ApiConsumes('multipart/form-data')
  @ApiSubmitVendorProfile()
  submit(
    @Body() dto: SaveVendorProfileDto,
    @UploadedFiles()
    files: {
      portfolioImages?: Express.Multer.File[];
      verificationDocumentFiles?: Express.Multer.File[];
    },
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.vendorProfileService.submit(
      dto,
      files ?? {},
      user?.userId ?? null,
    );
  }

  @Put(':id')
  @ResponseMessage('Success Update Vendor Profile')
  @UseInterceptors(SAVE_VENDOR_PROFILE_FILE_FIELDS)
  @ApiConsumes('multipart/form-data')
  @ApiUpdateVendorProfile()
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVendorProfileDto,
    @UploadedFiles()
    files: {
      portfolioImages?: Express.Multer.File[];
      verificationDocumentFiles?: Express.Multer.File[];
    },
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.vendorProfileService.update(
      id,
      dto,
      files ?? {},
      user?.userId ?? null,
    );
  }

  @Delete(':id')
  @ResponseMessage('Success Delete Vendor Profile')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiDeleteVendorProfile()
  remove(@Param('id', ParseIntPipe) id: number, @Req() request: Request) {
    const user = request.user as any;
    return this.vendorProfileService.remove(id, user?.userId ?? null);
  }

  @Put(':id/verify')
  @ResponseMessage('Success Verify Vendor Profile')
  @ApiVerifyVendorProfile()
  verify(@Param('id', ParseIntPipe) id: number, @Req() request: Request) {
    const user = request.user as any;
    return this.vendorProfileService.verify(id, user?.userId ?? null);
  }

  @Put(':id/reject')
  @ResponseMessage('Success Reject Vendor Profile')
  @ApiRejectVendorProfile()
  reject(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectVendorProfileDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.vendorProfileService.reject(id, dto, user?.userId ?? null);
  }
}
