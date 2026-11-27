import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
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
import { OrderMessagesService } from './order-messages.service';
import { CreateOrderMessageDto } from './dto/create-order-message.dto';
import { FindAllOrderMessageDto } from './dto/find-all-order-message.dto';
import { ORDER_MESSAGE_MAX_IMAGES } from './order-message.enum';
import { JwtAuthGuard } from '../../master/auth/guards/jwt-auth.guard';
import { uploadLimits } from '../../../common/upload/upload-validation';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import {
  ApiFindAllOrderMessage,
  ApiCreateOrderMessage,
  ApiMarkOrderMessagesRead,
} from './decorators/order-messages-swagger.decorator';

const ORDER_MESSAGE_FILE_FIELDS = FileFieldsInterceptor(
  [{ name: 'images', maxCount: ORDER_MESSAGE_MAX_IMAGES }],
  { limits: uploadLimits(ORDER_MESSAGE_MAX_IMAGES) },
);

@ApiTags('Order Messages')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('orders/:orderId/messages')
export class OrderMessagesController {
  constructor(private readonly orderMessagesService: OrderMessagesService) {}

  @Get()
  @ResponseMessage('Success Get Order Messages')
  @ApiFindAllOrderMessage()
  findAll(
    @Param('orderId') orderId: string,
    @Query() query: FindAllOrderMessageDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.orderMessagesService.findAll(
      orderId,
      query,
      user?.userId ?? null,
    );
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage('Success Send Order Message')
  @UseInterceptors(ORDER_MESSAGE_FILE_FIELDS)
  @ApiConsumes('multipart/form-data')
  @ApiCreateOrderMessage()
  create(
    @Param('orderId') orderId: string,
    @Body() dto: CreateOrderMessageDto,
    @UploadedFiles() files: { images?: Express.Multer.File[] },
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.orderMessagesService.create(
      orderId,
      dto,
      files?.images ?? [],
      user?.userId ?? null,
    );
  }

  @Put('read')
  @ResponseMessage('Success Mark Order Messages As Read')
  @ApiMarkOrderMessagesRead()
  markAsRead(@Param('orderId') orderId: string, @Req() request: Request) {
    const user = request.user as any;
    return this.orderMessagesService.markAsRead(orderId, user?.userId ?? null);
  }
}
