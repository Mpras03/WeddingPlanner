import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { OrderMessage } from './entities/order-message.entity';
import { Order } from '../orders/entities/order.entity';
import { OrderStatus } from '../orders/order-status.enum';
import { User } from '../../master/users/entities/user.entity';
import { CreateOrderMessageDto } from './dto/create-order-message.dto';
import { FindAllOrderMessageDto } from './dto/find-all-order-message.dto';
import {
  ORDER_MESSAGE_MAX_IMAGES,
  OrderMessageSenderRole,
} from './order-message.enum';
import { AttachmentService } from '../../master/attachment/attachment.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/notification-type.enum';
import { NotificationActionUrl } from '../notifications/notification-action-url';
import {
  CallerContext,
  CallerContextService,
} from '../../../common/auth/caller-context.service';
import {
  AppErrorCode,
  appConflict,
  appForbidden,
} from '../../../common/errors/app-error';

const ORDER_MESSAGE_REFERENCE_TABLE = 'order_messages';
const CHAT_IMAGE_ATTACHMENT_CATEGORY = 'chat_image';

// Order yang sudah ditutup tanpa layanan berjalan — percakapan tetap bisa dibaca, tapi tidak bisa dibalas.
const CLOSED_ORDER_STATUSES: string[] = [
  OrderStatus.CANCELLED,
  OrderStatus.REJECTED_BY_VENDOR,
];

type OrderParticipantRole = OrderMessageSenderRole | null;

@Injectable()
export class OrderMessagesService {
  private readonly logger = new Logger(OrderMessagesService.name);

  constructor(
    @InjectRepository(OrderMessage)
    private readonly orderMessageRepository: Repository<OrderMessage>,

    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,

    private readonly attachmentService: AttachmentService,
    private readonly notificationsService: NotificationsService,
    private readonly callerContextService: CallerContextService,
  ) {}

  //=========================== GET RIWAYAT PERCAKAPAN PESANAN (PAGINATION + jumlah belum dibaca) ======================================
  // Halaman 1 = pesan terbaru, isi halaman diurutkan lama → baru. Customer pemilik order, vendor
  // penerima order, dan admin boleh membaca.
  async findAll(
    orderId: string,
    query: FindAllOrderMessageDto,
    requestUserId: number | null,
  ) {
    const { pageNumber = 1, pageSize = 30 } = query;
    const order = await this.getOrderOrThrow(orderId);
    const caller = await this.callerContextService.resolve(requestUserId);
    this.resolveParticipantRole(order, caller, 'read');

    const [rows, total, unreadCount] = await Promise.all([
      this.orderMessageRepository.find({
        where: { order: { id: order.id }, active: true },
        relations: { sender: true },
        order: { id: 'DESC' },
        skip: (pageNumber - 1) * pageSize,
        take: pageSize,
      }),
      this.orderMessageRepository.count({
        where: { order: { id: order.id }, active: true },
      }),
      requestUserId !== null
        ? this.orderMessageRepository.count({
            where: {
              order: { id: order.id },
              active: true,
              isRead: false,
              sender: { id: Not(requestUserId) },
            },
          })
        : Promise.resolve(0),
    ]);

    const data = await Promise.all(
      rows.reverse().map((message) => this.toResponse(message, requestUserId)),
    );

    return {
      data,
      total,
      pageNumber,
      pageSize,
      unreadCount,
      canSend: this.canSend(order, caller),
    };
  }
  //========================================================================================

  //=========================== KIRIM PESAN (teks dan/atau gambar) ======================================
  async create(
    orderId: string,
    dto: CreateOrderMessageDto,
    files: Express.Multer.File[],
    requestUserId: number | null,
  ) {
    const order = await this.getOrderOrThrow(orderId);
    const caller = await this.callerContextService.resolve(requestUserId);
    const senderRole = this.resolveParticipantRole(order, caller, 'write');

    if (CLOSED_ORDER_STATUSES.includes(order.status)) {
      throw appConflict(
        AppErrorCode.ORDER_CLOSED,
        'Pesanan ini sudah ditutup, percakapan tidak dapat dilanjutkan',
      );
    }

    const text = dto.message?.trim() ?? '';
    if (!text && !files.length) {
      throw new BadRequestException('Pesan atau gambar wajib diisi');
    }
    if (files.length > ORDER_MESSAGE_MAX_IMAGES) {
      throw new BadRequestException(
        `Maksimal ${ORDER_MESSAGE_MAX_IMAGES} gambar per pesan`,
      );
    }
    if (files.some((file) => !file.mimetype?.startsWith('image/'))) {
      throw new BadRequestException(
        'Lampiran percakapan hanya boleh berupa gambar',
      );
    }

    const actorUserId = String(requestUserId);

    const saved = await this.orderMessageRepository.save(
      this.orderMessageRepository.create({
        order: { id: order.id } as Order,
        sender: { id: requestUserId } as User,
        senderRole,
        message: text || null,
        isRead: false,
        active: true,
        createdBy: actorUserId,
        createdAt: new Date(),
      }),
    );

    for (const [index, file] of files.entries()) {
      try {
        await this.attachmentService.create(
          file,
          {
            referenceTable: ORDER_MESSAGE_REFERENCE_TABLE,
            referenceId: Number(saved.id),
            category: CHAT_IMAGE_ATTACHMENT_CATEGORY,
            sortOrder: index,
          },
          actorUserId,
        );
      } catch (error: any) {
        this.logger.warn(
          `Gagal upload gambar pesan ke-${index}: ${error.message}`,
        );
      }
    }

    await this.notifyCounterparts(order, senderRole, text);

    const message = await this.orderMessageRepository.findOne({
      where: { id: saved.id },
      relations: { sender: true },
    });
    return await this.toResponse(message ?? saved, requestUserId);
  }
  //========================================================================================

  //=========================== TANDAI PESAN PIHAK LAWAN SUDAH DIBACA ======================================
  // Admin yang hanya memantau tidak menandai pesan sebagai dibaca.
  async markAsRead(
    orderId: string,
    requestUserId: number | null,
  ): Promise<{ updated: number }> {
    const order = await this.getOrderOrThrow(orderId);
    const caller = await this.callerContextService.resolve(requestUserId);
    const role = this.resolveParticipantRole(order, caller, 'read');

    if (requestUserId === null || role === OrderMessageSenderRole.ADMIN) {
      return { updated: 0 };
    }

    const result = await this.orderMessageRepository.update(
      {
        order: { id: order.id },
        isRead: false,
        sender: { id: Not(requestUserId) },
      },
      {
        isRead: true,
        readAt: new Date(),
        modifiedBy: String(requestUserId),
        modifiedAt: new Date(),
      },
    );

    return { updated: result.affected ?? 0 };
  }
  //========================================================================================

  //============================ HELPER: PERAN CALLER DI ORDER INI ==============================
  // read : customer pemilik, vendor penerima, atau admin.
  // write: customer pemilik, vendor penerima; admin hanya bila order sedang DISPUTED (mediasi).
  private resolveParticipantRole(
    order: Order,
    caller: CallerContext,
    mode: 'read' | 'write',
  ): OrderMessageSenderRole {
    const role = this.participantRole(order, caller);
    if (
      role === OrderMessageSenderRole.CUSTOMER ||
      role === OrderMessageSenderRole.VENDOR
    ) {
      return role;
    }
    if (
      caller.isAdmin &&
      (mode === 'read' || order.status === (OrderStatus.DISPUTED as string))
    ) {
      return OrderMessageSenderRole.ADMIN;
    }
    throw appForbidden('Anda tidak berhak mengakses percakapan pesanan ini');
  }

  private participantRole(
    order: Order,
    caller: CallerContext,
  ): OrderParticipantRole {
    if (
      caller.customerProfileId !== null &&
      caller.customerProfileId === order.customer.id
    ) {
      return OrderMessageSenderRole.CUSTOMER;
    }
    if (
      caller.vendorProfileId !== null &&
      caller.vendorProfileId === order.vendor.id
    ) {
      return OrderMessageSenderRole.VENDOR;
    }
    return null;
  }

  private canSend(order: Order, caller: CallerContext): boolean {
    if (CLOSED_ORDER_STATUSES.includes(order.status)) {
      return false;
    }
    if (this.participantRole(order, caller) !== null) {
      return true;
    }
    return caller.isAdmin && order.status === (OrderStatus.DISPUTED as string);
  }
  //========================================================================================

  //============================ HELPER: NOTIFIKASI KE PIHAK LAWAN ==============================
  // Dedup 5 menit di NotificationsService mencegah banjir notifikasi saat chat beruntun.
  private async notifyCounterparts(
    order: Order,
    senderRole: OrderMessageSenderRole,
    text: string,
  ): Promise<void> {
    const preview = text
      ? text.length > 100
        ? `${text.slice(0, 100)}…`
        : text
      : '[Gambar]';
    const targets: { userId: number; actionUrl: string }[] = [];

    if (senderRole !== OrderMessageSenderRole.CUSTOMER) {
      targets.push({
        userId: order.customer.user.id,
        actionUrl: NotificationActionUrl.customerOrder(order.id),
      });
    }
    if (senderRole !== OrderMessageSenderRole.VENDOR) {
      targets.push({
        userId: order.vendor.user.id,
        actionUrl: NotificationActionUrl.vendorOrder(order.id),
      });
    }

    for (const target of targets) {
      await this.notificationsService.notify({
        userId: target.userId,
        type: NotificationType.ORDER_MESSAGE,
        title: `Pesan baru untuk pesanan #${order.orderNumber}`,
        message: preview,
        referenceTable: 'orders',
        referenceId: order.id,
        actionUrl: target.actionUrl,
      });
    }
  }
  //========================================================================================

  //============================ HELPER: BENTUK RESPONSE PESAN ==============================
  private async toResponse(
    message: OrderMessage,
    requestUserId: number | null,
  ) {
    const images = await this.attachmentService.findAll({
      referenceTable: ORDER_MESSAGE_REFERENCE_TABLE,
      referenceId: Number(message.id),
      category: CHAT_IMAGE_ATTACHMENT_CATEGORY,
      pageNumber: 1,
      pageSize: ORDER_MESSAGE_MAX_IMAGES,
    });

    const senderId = message.sender?.id ?? null;

    return {
      id: message.id,
      message: message.message,
      senderRole: message.senderRole,
      sender: message.sender
        ? { id: message.sender.id, fullname: message.sender.fullname }
        : null,
      isMine:
        senderId !== null &&
        requestUserId !== null &&
        Number(senderId) === Number(requestUserId),
      isRead: message.isRead,
      readAt: message.readAt,
      createdAt: message.createdAt,
      imageAttachmentIds: images.data.map((attachment) => attachment.id),
    };
  }
  //========================================================================================

  private async getOrderOrThrow(id: string): Promise<Order> {
    const order = await this.orderRepository.findOne({
      where: { id },
      relations: { customer: { user: true }, vendor: { user: true } },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }
}
