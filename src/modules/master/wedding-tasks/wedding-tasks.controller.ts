import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { WeddingTasksService } from './wedding-tasks.service';
import { CreateWeddingTaskDto } from './dto/create-wedding-task.dto';
import { UpdateWeddingTaskDto } from './dto/update-wedding-task.dto';
import { FindAllWeddingTaskDto } from './dto/find-all-wedding-task.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import {
  ApiFindAllWeddingTask,
  ApiFindOneWeddingTask,
  ApiCreateWeddingTask,
  ApiUpdateWeddingTask,
  ApiDeleteWeddingTask,
} from './decorators/wedding-tasks-swagger.decorator';

@ApiTags('Wedding Tasks')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('wedding-tasks')
export class WeddingTasksController {

  constructor(
    private readonly weddingTasksService: WeddingTasksService,
  ) {}

  @Get()
  @ResponseMessage("Success Get All Wedding Task")
  @ApiFindAllWeddingTask()
  findAll(
    @Query() query: FindAllWeddingTaskDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.weddingTasksService.findAll(query, user?.userId ?? null);
  }

  @Get(':id')
  @ResponseMessage("Success Get Wedding Task By Id")
  @ApiFindOneWeddingTask()
  findOne(
    @Param('id') id: string,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.weddingTasksService.findOne(id, user?.userId ?? null);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage("Success Create Wedding Task")
  @ApiCreateWeddingTask()
  create(
    @Body() dto: CreateWeddingTaskDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.weddingTasksService.create(dto, user?.userId ?? null);
  }

  @Put(':id')
  @ResponseMessage("Success Update Wedding Task")
  @ApiUpdateWeddingTask()
  update(
    @Param('id') id: string,
    @Body() dto: UpdateWeddingTaskDto,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.weddingTasksService.update(id, dto, user?.userId ?? null);
  }

  @Delete(':id')
  @ResponseMessage("Success Delete Wedding Task")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiDeleteWeddingTask()
  remove(
    @Param('id') id: string,
    @Req() request: Request,
  ) {
    const user = request.user as any;
    return this.weddingTasksService.remove(id, user?.userId ?? null);
  }

}
