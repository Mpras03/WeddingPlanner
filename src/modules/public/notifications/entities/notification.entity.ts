import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  ValueTransformer,
} from 'typeorm';
import { User } from '../../../master/users/entities/user.entity';

// int8/bigserial & bigint: pg selalu mengembalikan ini sebagai string agar tidak kehilangan presisi.
const bigintTransformer: ValueTransformer = {
  to: (value?: number) => value,
  from: (value?: string | null) =>
    value === null || value === undefined ? value : parseInt(value, 10),
};

// Data transaksi (bukan master data) sengaja ditaruh di schema public, sama seperti orders/order_payments.
@Entity({ name: 'notifications', schema: 'public' })
export class Notification {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  // Referensi ke users langsung (bukan customer_profiles/vendor_profiles) karena penerima notifikasi
  // bisa siapa saja terlepas dari role-nya (customer, vendor, ataupun admin).
  @ManyToOne(() => User)
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ type: 'varchar', length: 50 })
  type: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text' })
  message: string;

  // Referensi polimorfik ke entitas pemicu (orders, order_payments, vendor_profiles, dst) — mengikuti
  // pola yang sama dengan Attachment.referenceTable/referenceId, supaya menambah sumber notifikasi
  // baru di masa depan tidak perlu kolom FK baru tiap kali.
  @Column({
    name: 'reference_table',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  referenceTable: string | null;

  @Column({
    name: 'reference_id',
    type: 'bigint',
    nullable: true,
    transformer: bigintTransformer,
  })
  referenceId: number | null;

  @Column({ name: 'action_url', type: 'varchar', length: 500, nullable: true })
  actionUrl: string | null;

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
