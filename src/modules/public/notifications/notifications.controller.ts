import { Controller, Get, Param, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { NotificationsService } from './notifications.service';
import { FindAllNotificationDto } from './dto/find-all-notification.dto';
import { JwtAuthGuard } from '../../master/auth/guards/jwt-auth.guard';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import {
  ApiFindAllNotification,
  ApiMarkNotificationAsRead,
  ApiMarkAllNotificationsAsRead,
} from './decorators/notifications-swagger.decorator';

@ApiTags('Notifications')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {

  constructor(
    private readonly notificationsService: NotificationsService,
  ) {}

  @Get()
  @ResponseMessage("Success Get All Notification")
  @ApiFindAllNotification()
  findAll(
    @Query() query: FindAllNotificationDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.notificationsService.findAll(query, user?.userId ?? null);
  }

  @Put('read-all')
  @ResponseMessage("Success Mark All Notifications As Read")
  @ApiMarkAllNotificationsAsRead()
  markAllAsRead(
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.notificationsService.markAllAsRead(user?.userId ?? null);
  }

  @Put(':id/read')
  @ResponseMessage("Success Mark Notification As Read")
  @ApiMarkNotificationAsRead()
  markAsRead(
    @Param('id') id: string,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.notificationsService.markAsRead(id, user?.userId ?? null);
  }

}
