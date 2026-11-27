import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { Notification } from './entities/notification.entity';
import { User } from '../../master/users/entities/user.entity';
import { FindAllNotificationDto } from './dto/find-all-notification.dto';
import { NotificationType } from './notification-type.enum';

export interface NotifyParams {
  userId: number;
  type: NotificationType;
  title: string;
  message: string;
  referenceTable?: string;
  referenceId?: number | string;
  actionUrl?: string;
}

// Jendela waktu untuk deteksi duplikat — bukan untuk mencegah kejadian yang sama terjadi lagi
// secara sah di kemudian hari (mis. bukti pembayaran ditolak dua kali di order yang sama), tapi
// untuk menjaga dari panggilan ganda yang tidak disengaja (double-click, retry) dalam siklus
// request yang sama.
const DUPLICATE_WINDOW_MINUTES = 5;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
  ) {}

  //=========================== KIRIM NOTIFIKASI (dipakai modul lain: orders, order-payments, vendor-profile) ======================================
  // Tidak pernah throw — kegagalan membuat notifikasi tidak boleh membatalkan aksi bisnis utama
  // yang memicunya (sama seperti pola pengiriman OTP di RegisterService yang gagalnya cuma di-log).
  async notify(params: NotifyParams): Promise<void> {
    try {
      const isDuplicate = await this.isRecentDuplicate(params);
      if (isDuplicate) {
        return;
      }

      const notification = this.notificationRepository.create({
        user: { id: params.userId } as User,
        type: params.type,
        title: params.title,
        message: params.message,
        referenceTable: params.referenceTable ?? null,
        referenceId:
          params.referenceId !== undefined ? Number(params.referenceId) : null,
        actionUrl: params.actionUrl ?? null,
        isRead: false,
        active: true,
        createdAt: new Date(),
      });

      await this.notificationRepository.save(notification);
    } catch (error: any) {
      this.logger.warn(
        `Gagal membuat notifikasi (${params.type} untuk user ${params.userId}): ${error.message}`,
      );
    }
  }
  //========================================================================================

  //=========================== GET ALL NOTIFIKASI MILIK CALLER (PAGINATION + jumlah belum dibaca) ======================================
  async findAll(query: FindAllNotificationDto, requestUserId: number | null) {
    const { isRead, pageNumber = 1, pageSize = 10 } = query;

    if (requestUserId === null) {
      return { data: [], total: 0, pageNumber, pageSize, unreadCount: 0 };
    }

    const [data, total, unreadCount] = await Promise.all([
      this.notificationRepository.find({
        where: {
          user: { id: requestUserId },
          active: true,
          ...(isRead !== undefined ? { isRead } : {}),
        },
        order: { id: 'DESC' },
        skip: (pageNumber - 1) * pageSize,
        take: pageSize,
      }),
      this.notificationRepository.count({
        where: {
          user: { id: requestUserId },
          active: true,
          ...(isRead !== undefined ? { isRead } : {}),
        },
      }),
      this.notificationRepository.count({
        where: { user: { id: requestUserId }, active: true, isRead: false },
      }),
    ]);

    return {
      data,
      total,
      pageNumber,
      pageSize,
      unreadCount,
    };
  }
  //========================================================================================

  //=========================== TANDAI SATU NOTIFIKASI SUDAH DIBACA ======================================
  async markAsRead(id: string, requestUserId: number | null) {
    const notification = await this.getNotificationOrThrow(id);
    this.assertOwnership(notification, requestUserId);

    if (!notification.isRead) {
      notification.isRead = true;
      notification.readAt = new Date();
      notification.modifiedBy =
        requestUserId !== null ? String(requestUserId) : null;
      notification.modifiedAt = new Date();
      await this.notificationRepository.save(notification);
    }

    return notification;
  }
  //========================================================================================

  //=========================== TANDAI SEMUA NOTIFIKASI MILIK CALLER SUDAH DIBACA ======================================
  async markAllAsRead(
    requestUserId: number | null,
  ): Promise<{ updated: number }> {
    if (requestUserId === null) {
      return { updated: 0 };
    }

    const result = await this.notificationRepository.update(
      { user: { id: requestUserId }, isRead: false },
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

  //============================ HELPER: CEK DUPLIKAT DALAM JENDELA WAKTU SINGKAT ==============================
  private async isRecentDuplicate(params: NotifyParams): Promise<boolean> {
    if (!params.referenceTable || params.referenceId === undefined) {
      return false;
    }

    const since = new Date(Date.now() - DUPLICATE_WINDOW_MINUTES * 60 * 1000);

    const existing = await this.notificationRepository.findOne({
      where: {
        user: { id: params.userId },
        type: params.type,
        referenceTable: params.referenceTable,
        referenceId: Number(params.referenceId),
        createdAt: MoreThan(since),
      },
    });

    return !!existing;
  }
  //========================================================================================

  private assertOwnership(
    notification: Notification,
    requestUserId: number | null,
  ): void {
    if (requestUserId === null || notification.user.id !== requestUserId) {
      throw new ForbiddenException(
        'Anda tidak berhak mengakses notifikasi ini',
      );
    }
  }

  private async getNotificationOrThrow(id: string): Promise<Notification> {
    const notification = await this.notificationRepository.findOne({
      where: { id },
      relations: { user: true },
    });

    if (!notification) {
      throw new NotFoundException('Notification not found');
    }

    return notification;
  }
}
