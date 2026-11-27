import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, ILike, In, LessThan, Repository } from 'typeorm';
import { WeddingTask } from './entities/wedding-task.entity';
import { WeddingTaskSubtask } from './entities/wedding-task-subtask.entity';
import { CustomerProfile } from '../customer-profile/entities/customer-profile.entity';
import { Order } from '../../public/orders/entities/order.entity';
import {
  CreateWeddingTaskDto,
  WeddingTaskSubtaskItemDto,
} from './dto/create-wedding-task.dto';
import { UpdateWeddingTaskDto } from './dto/update-wedding-task.dto';
import { FindAllWeddingTaskDto } from './dto/find-all-wedding-task.dto';
import { WeddingTaskStatus } from './wedding-task-status.enum';

@Injectable()
export class WeddingTasksService {
  constructor(
    @InjectRepository(WeddingTask)
    private readonly weddingTaskRepository: Repository<WeddingTask>,

    @InjectRepository(WeddingTaskSubtask)
    private readonly weddingTaskSubtaskRepository: Repository<WeddingTaskSubtask>,

    @InjectRepository(CustomerProfile)
    private readonly customerProfileRepository: Repository<CustomerProfile>,

    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
  ) {}

  //=========================== GET ALL WEDDING TASK MILIK CALLER (PAGINATION) ======================================
  async findAll(query: FindAllWeddingTaskDto, requestUserId: number | null) {
    const customer = await this.getCustomerOrThrow(requestUserId);

    const {
      filter,
      category,
      status,
      important,
      overdue,
      sortBy,
      pageNumber = 1,
      pageSize = 10,
    } = query;

    const baseWhere: FindOptionsWhere<WeddingTask> = {
      customer: { id: customer.id },
      ...(category ? { category } : {}),
      ...(important !== undefined ? { important } : {}),
      ...(overdue
        ? {
            dueDate: LessThan(new Date().toISOString().slice(0, 10)),
            status: In([WeddingTaskStatus.TODO, WeddingTaskStatus.IN_PROGRESS]),
          }
        : status
          ? { status }
          : {}),
    };

    const [data, total] = await this.weddingTaskRepository.findAndCount({
      where: filter
        ? [
            { ...baseWhere, title: ILike(`%${filter}%`) },
            { ...baseWhere, assignee: ILike(`%${filter}%`) },
            { ...baseWhere, notes: ILike(`%${filter}%`) },
          ]
        : baseWhere,
      relations: {
        order: true,
        subtasks: true,
      },
      order:
        sortBy === 'due_desc'
          ? { dueDate: 'DESC' }
          : sortBy === 'due_asc'
            ? { dueDate: 'ASC' }
            : { id: 'DESC' },
      skip: (pageNumber - 1) * pageSize,
      take: pageSize,
    });

    return {
      data,
      total,
      pageNumber,
      pageSize,
    };
  }
  //========================================================================================

  //=========================== GET WEDDING TASK BY ID (+ subtasks) ======================================
  async findOne(
    id: string,
    requestUserId: number | null,
  ): Promise<WeddingTask> {
    const task = await this.getTaskOrThrow(id);
    await this.assertOwnership(task, requestUserId);
    return task;
  }
  //========================================================================================

  //=========================== CREATE WEDDING TASK (+ subtasks) ======================================
  async create(dto: CreateWeddingTaskDto, requestUserId: number | null) {
    const customer = await this.getCustomerOrThrow(requestUserId);
    const order = await this.resolveOrderOrThrow(dto.orderId, customer.id);

    const task = this.weddingTaskRepository.create({
      customer,
      order,
      title: dto.title,
      category: dto.category,
      guide: dto.guide,
      daysBeforeEvent: dto.daysBeforeEvent,
      dueDate: dto.dueDate,
      customDue: dto.customDue ?? false,
      important: dto.important ?? false,
      status: dto.status ?? WeddingTaskStatus.TODO,
      assignee: dto.assignee,
      notes: dto.notes,
      externalVendor: dto.externalVendor,
      sortOrder: dto.sortOrder ?? 0,
      active: true,
      createdBy: requestUserId !== null ? String(requestUserId) : null,
      createdAt: new Date(),
    });

    const saved = await this.weddingTaskRepository.save(task);

    if (dto.subtasks?.length) {
      await this.replaceSubtasks(saved.id, dto.subtasks, requestUserId);
    }

    return await this.findOne(saved.id, requestUserId);
  }
  //========================================================================================

  //=========================== UPDATE WEDDING TASK (+ ganti subtasks) ======================================
  // Kirim field `subtasks` untuk MENGGANTI SELURUH daftar subtask (bukan menambah) — kalau tidak
  // dikirim, subtask yang ada tidak disentuh. Ini juga endpoint yang dipakai untuk toggle status
  // cepat dari list (cukup kirim { status }).
  async update(
    id: string,
    dto: UpdateWeddingTaskDto,
    requestUserId: number | null,
  ) {
    const task = await this.getTaskOrThrow(id);
    await this.assertOwnership(task, requestUserId);

    if (dto.orderId !== undefined) {
      task.order = await this.resolveOrderOrThrow(
        dto.orderId ?? undefined,
        task.customer.id,
      );
    }

    const fields = {
      title: dto.title,
      category: dto.category,
      guide: dto.guide,
      daysBeforeEvent: dto.daysBeforeEvent,
      dueDate: dto.dueDate,
      customDue: dto.customDue,
      important: dto.important,
      status: dto.status,
      assignee: dto.assignee,
      notes: dto.notes,
      externalVendor: dto.externalVendor,
      sortOrder: dto.sortOrder,
    };

    Object.assign(
      task,
      Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
      ),
    );
    task.modifiedBy = requestUserId !== null ? String(requestUserId) : null;
    task.modifiedAt = new Date();

    await this.weddingTaskRepository.save(task);

    if (dto.subtasks !== undefined) {
      await this.replaceSubtasks(task.id, dto.subtasks, requestUserId);
    }

    return await this.findOne(task.id, requestUserId);
  }
  //========================================================================================

  //=========================== DELETE WEDDING TASK (+ subtasks, cascade) ======================================
  async remove(id: string, requestUserId: number | null): Promise<void> {
    const task = await this.getTaskOrThrow(id);
    await this.assertOwnership(task, requestUserId);
    await this.weddingTaskRepository.remove(task);
  }
  //========================================================================================

  //============================ HELPER: GANTI SELURUH SUBTASK (delete-then-recreate) ==============================
  // Subtask tidak punya id yang dikenal frontend (cuma {title, done}), jadi replace-all lebih
  // sesuai daripada diff — sama seperti replaceForUser di contacts (vendor-profile save-draft).
  private async replaceSubtasks(
    taskId: string,
    items: WeddingTaskSubtaskItemDto[],
    requestUserId: number | null,
  ): Promise<void> {
    await this.weddingTaskSubtaskRepository.delete({ task: { id: taskId } });

    if (!items.length) {
      return;
    }

    const actorUserId = requestUserId !== null ? String(requestUserId) : null;
    const subtasks = items.map((item, index) =>
      this.weddingTaskSubtaskRepository.create({
        task: { id: taskId } as WeddingTask,
        title: item.title,
        done: item.done ?? false,
        sortOrder: index,
        active: true,
        createdBy: actorUserId,
        createdAt: new Date(),
      }),
    );

    await this.weddingTaskSubtaskRepository.save(subtasks);
  }
  //========================================================================================

  //============================ HELPER: RESOLVE ORDER MILIK CUSTOMER (opsional) ==============================
  private async resolveOrderOrThrow(
    orderId: number | undefined,
    customerId: number,
  ): Promise<Order | null> {
    if (!orderId) {
      return null;
    }

    const order = await this.orderRepository.findOne({
      where: { id: String(orderId) },
      relations: { customer: true },
    });
    if (!order || order.customer.id !== customerId) {
      throw new NotFoundException('Order not found');
    }

    return order;
  }
  //========================================================================================

  //============================ HELPER: PASTIKAN CALLER PEMILIK TUGAS ==============================
  private async assertOwnership(
    task: WeddingTask,
    requestUserId: number | null,
  ): Promise<void> {
    const customer = await this.getCustomerOrThrow(requestUserId);
    if (task.customer.id !== customer.id) {
      throw new ForbiddenException('Anda tidak berhak mengakses tugas ini');
    }
  }
  //========================================================================================

  private async getCustomerOrThrow(
    requestUserId: number | null,
  ): Promise<CustomerProfile> {
    if (requestUserId === null) {
      throw new NotFoundException('Customer profile not found for this user');
    }

    const customer = await this.customerProfileRepository.findOne({
      where: { user: { id: requestUserId } },
    });
    if (!customer) {
      throw new NotFoundException('Customer profile not found for this user');
    }

    return customer;
  }

  private async getTaskOrThrow(id: string): Promise<WeddingTask> {
    const task = await this.weddingTaskRepository.findOne({
      where: { id },
      relations: { customer: true, order: true, subtasks: true },
    });

    if (!task) {
      throw new NotFoundException('Wedding task not found');
    }

    return task;
  }
}
