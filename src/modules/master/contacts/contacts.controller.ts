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
  UseGuards,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ContactsService } from './contacts.service';
import { CreateContactDto } from './dto/create-contact.dto';
import { UpdateContactDto } from './dto/update-contact.dto';
import { FindAllContactDto } from './dto/find-all-contact.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import { CallerContextService } from '../../../common/auth/caller-context.service';
import {
  ApiGetAllContact,
  ApiGetContactById,
  ApiCreateContact,
  ApiUpdateContact,
  ApiDeleteContact,
} from './decorators/contacts-swagger.decorator';

@ApiTags('Contacts')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('contacts')
export class ContactsController {
  constructor(
    private readonly contactsService: ContactsService,
    private readonly callerContextService: CallerContextService,
  ) {}

  @Get('user/:userId')
  @ResponseMessage('Success Get All Contact')
  @ApiGetAllContact()
  async findAll(
    @Param('userId', ParseIntPipe) userId: number,
    @Query() query: FindAllContactDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    await this.callerContextService.assertSelfOrAdmin(
      userId,
      user?.userId ?? null,
      'Anda tidak berhak mengakses kontak milik user lain',
    );
    return this.contactsService.findAllByUser(userId, query);
  }

  @Get(':id')
  @ResponseMessage('Success Get Contact By Id')
  @ApiGetContactById()
  findOne(@Param('id') id: string, @Req() request: Request) {
    const user = request.user as any;
    return this.contactsService.findOne(id, user?.userId ?? null);
  }

  @Post('user/:userId')
  @ResponseMessage('Success Create Contact')
  @ApiCreateContact()
  async create(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: CreateContactDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    await this.callerContextService.assertSelfOrAdmin(
      userId,
      user?.userId ?? null,
      'Anda tidak berhak mengakses kontak milik user lain',
    );
    return this.contactsService.create(userId, dto);
  }

  @Put(':id')
  @ResponseMessage('Success Update Contact')
  @ApiUpdateContact()
  update(
    @Param('id') id: string,
    @Body() dto: UpdateContactDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.contactsService.update(id, dto, user?.userId ?? null);
  }

  @Delete(':id')
  @ResponseMessage('Success Delete Contact')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiDeleteContact()
  remove(@Param('id') id: string, @Req() request: Request) {
    const user = request.user as any;
    return this.contactsService.remove(id, user?.userId ?? null);
  }
}
