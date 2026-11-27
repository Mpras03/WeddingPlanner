import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  assertValidUpload,
  IMAGE_OR_PDF_MIME_TYPES,
  uploadLimits,
} from '../../../common/upload/upload-validation';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AttachmentService } from './attachment.service';
import { AttachmentAccessService } from './attachment-access.service';
import {
  ApiCreateAttachment,
  ApiDeleteAttachment,
  ApiFindAllAttachment,
  ApiFindOneAttachment,
  ApiGetAttachmentFile,
  ApiUpdateAttachment,
} from './decorators/attachment-swagger.decorator';
import { CreateAttachmentDto } from './dto/create-attachment.dto';
import { FindAllAttachmentDto } from './dto/find-all-attachment.dto';
import { UpdateAttachmentDto } from './dto/update-attachment.dto';

// Content-Disposition inline dengan nama aman: karakter non-ASCII/kontrol/tanda kutip diganti "_" pada
// filename, dan nama aslinya dikirim ter-encode lewat filename*.
export function inlineDisposition(originalName: string): string {
  const fallback = (originalName || 'file')
    .replace(/[^\x20-\x7e]|["\\;]/g, '_')
    .slice(0, 150);
  const encoded = encodeURIComponent(originalName || 'file').replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `inline; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

// Semua endpoint generik attachment memvalidasi akses lewat AttachmentAccessService
// (aturan per tabel referensi ada di file tersebut).
@ApiTags('Attachments')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('attachments')
export class AttachmentController {
  constructor(
    private readonly attachmentService: AttachmentService,
    private readonly attachmentAccessService: AttachmentAccessService,
  ) {}

  @Get()
  @ResponseMessage('Success Get All Attachment')
  @ApiFindAllAttachment()
  async findAll(@Query() query: FindAllAttachmentDto, @Req() request: Request) {
    const user = request.user as any;
    const userId = user?.userId ?? null;
    await this.attachmentAccessService.assertCanList(query, userId);

    const page = await this.attachmentService.findAll(query);
    const visible = await this.attachmentAccessService.filterVisible(
      page.data,
      userId,
    );
    return {
      ...page,
      data: visible,
      total: visible.length === page.data.length ? page.total : visible.length,
    };
  }

  @Get(':id')
  @ResponseMessage('Success Get Attachment By Id')
  @ApiFindOneAttachment()
  async findOne(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    const attachment = await this.attachmentService.findOne(String(id));
    await this.attachmentAccessService.assertCanRead(
      attachment,
      user?.userId ?? null,
    );
    return attachment;
  }

  @Get(':id/file')
  @ApiGetAttachmentFile()
  async getFile(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: Request,
    @Res() res: Response,
  ) {
    const user = request.user as any;
    const attachment = await this.attachmentService.findOne(String(id));
    await this.attachmentAccessService.assertCanRead(
      attachment,
      user?.userId ?? null,
    );

    const { stream } = await this.attachmentService.getFileStream(String(id));
    res.set({
      'Content-Type': attachment.mimeType,
      // filename ASCII aman (tanpa tanda kutip/CRLF) + filename* (RFC 5987) untuk nama asli
      'Content-Disposition': inlineDisposition(attachment.originalName),
      // jangan biarkan browser menebak tipe konten (mencegah file "gambar" dieksekusi sebagai HTML/JS)
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': attachment.sizeBytes,
      // File privat: jangan disimpan proxy/CDN bersama.
      'Cache-Control': 'private, max-age=300',
    });
    stream.pipe(res);
  }

  @Post()
  @ResponseMessage('Success Upload Attachment')
  @UseInterceptors(FileInterceptor('file', { limits: uploadLimits(1) }))
  @ApiConsumes('multipart/form-data')
  @ApiCreateAttachment()
  async create(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: CreateAttachmentDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    await this.attachmentAccessService.assertCanWrite(
      { referenceTable: dto.referenceTable, referenceId: dto.referenceId },
      user?.userId ?? null,
    );
    if (file) {
      assertValidUpload(file, {
        allowedMimeTypes: IMAGE_OR_PDF_MIME_TYPES,
        label: 'Lampiran',
      });
    }
    return this.attachmentService.create(file, dto, user?.userId ?? null);
  }

  @Put(':id')
  @ResponseMessage('Success Update Attachment')
  @ApiUpdateAttachment()
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAttachmentDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    const attachment = await this.attachmentService.findOne(String(id));
    await this.attachmentAccessService.assertCanWrite(
      attachment,
      user?.userId ?? null,
    );
    return this.attachmentService.update(String(id), dto, user?.userId ?? null);
  }

  @Delete(':id')
  @ResponseMessage('Success Delete Attachment')
  @ApiDeleteAttachment()
  async remove(@Param('id', ParseIntPipe) id: number, @Req() request: Request) {
    const user = request.user as any;
    const attachment = await this.attachmentService.findOne(String(id));
    await this.attachmentAccessService.assertCanWrite(
      attachment,
      user?.userId ?? null,
    );
    return this.attachmentService.remove(String(id));
  }
}
