import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Order } from '../../orders/entities/order.entity';
import { User } from '../../../master/users/entities/user.entity';

// Percakapan per pesanan antara customer & vendor (admin ikut bila order DISPUTED). Gambar
// lampiran disimpan di master.attachments (referenceTable order_messages, category chat_image).
@Entity({ name: 'order_messages', schema: 'public' })
export class OrderMessage {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @ManyToOne(() => Order, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: Order;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'sender_user_id' })
  sender: User;

  // CUSTOMER | VENDOR | ADMIN — peran pengirim di order ini (bukan role global user).
  @Column({ name: 'sender_role', type: 'varchar', length: 20 })
  senderRole: string;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  // Sudah dibaca oleh pihak lawan bicara.
  @Column({ name: 'is_read', type: 'boolean', default: false })
  isRead: boolean;

  @Column({ name: 'read_at', type: 'timestamp', nullable: true })
  readAt: Date | null;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @Column({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @Column({ name: 'created_by', type: 'varchar', length: 100, nullable: true })
  createdBy: string | null;

  @Column({ name: 'modified_at', type: 'timestamp', nullable: true })
  modifiedAt: Date | null;

  @Column({
    name: 'modified_by',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  modifiedBy: string | null;
}
