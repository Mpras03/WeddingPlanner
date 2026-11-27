import { UsersService } from './users.service';
import {
  Controller,
  Param,
  ParseIntPipe,
  Body,
  Get,
  Post,
  Put,
  Delete,
  HttpCode,
  HttpStatus,
  UseGuards,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { FindAllUsersDto } from './dto/find-all-users.dto';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import { AdminGuard } from '../../../common/auth/admin.guard';
import { CallerContextService } from '../../../common/auth/caller-context.service';
import { appForbidden } from '../../../common/errors/app-error';
import {
  ApiGetAllUsers,
  ApiGetUserById,
  ApiCreateUser,
  ApiUpdateUser,
  ApiDeleteUser,
} from './decorators/users-swagger.decorator';

@ApiTags('Users')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly callerContextService: CallerContextService,
  ) {}

  @Get()
  @UseGuards(AdminGuard)
  @ResponseMessage('Success Get All Users')
  @ApiGetAllUsers()
  findAll(@Query() query: FindAllUsersDto) {
    return this.usersService.findAll(query);
  }

  @Get(':id')
  @ResponseMessage('Success Get User By Id')
  @ApiGetUserById()
  async findOne(
    @Param('id', ParseIntPipe)
    id: number,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    await this.callerContextService.assertSelfOrAdmin(id, user?.userId ?? null);
    return this.usersService.findOne(id);
  }

  @Post()
  @UseGuards(AdminGuard)
  @ResponseMessage('Success Create User')
  @ApiCreateUser()
  create(@Body() dto: CreateUserDto) {
    return this.usersService.create(dto);
  }

  @Put(':id')
  @ResponseMessage('Success Update User')
  @ApiUpdateUser()
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    const caller = await this.callerContextService.assertSelfOrAdmin(
      id,
      user?.userId ?? null,
    );
    // Status aktif akun hanya boleh diubah admin — user biasa tidak bisa mengaktifkan/menonaktifkan akunnya sendiri.
    if (dto.active !== undefined && !caller.isAdmin) {
      throw appForbidden('Status aktif akun hanya dapat diubah oleh admin');
    }
    // Password & email adalah kunci pengambilalihan akun: tanpa password lama / verifikasi email baru,
    // token yang bocor akan jadi takeover permanen. User biasa mengganti password lewat alur lupa password
    // (OTP + resetToken); perubahan email dilakukan admin.
    if (!caller.isAdmin) {
      if (dto.password !== undefined) {
        throw appForbidden(
          'Password tidak dapat diubah lewat endpoint ini, gunakan fitur lupa password',
        );
      }
      if (dto.email !== undefined) {
        const current = await this.usersService.findOne(id);
        if (dto.email.trim().toLowerCase() !== current.email) {
          throw appForbidden('Email hanya dapat diubah oleh admin');
        }
      }
    }
    return this.usersService.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(AdminGuard)
  @ResponseMessage('Success Delete User')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiDeleteUser()
  remove(
    @Param('id', ParseIntPipe)
    id: number,
  ) {
    return this.usersService.remove(id);
  }
}
