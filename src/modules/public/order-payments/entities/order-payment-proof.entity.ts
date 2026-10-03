import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { OrderPayment } from './order-payment.entity';

// Satu baris per percobaan upload bukti transfer. File-nya tetap disimpan di master.attachments
// (category payment_proof) — tabel ini menyimpan status & alasan tolak per percobaan, supaya
// histori bukti (termasuk yang pernah ditolak) tidak hilang saat customer upload ulang.
@Entity({ name: 'order_payment_proofs', schema: 'public' })
export class OrderPaymentProof {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @ManyToOne(() => OrderPayment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_payment_id' })
  orderPayment: OrderPayment;

  // int8 → string (sama seperti Attachment.id)
  @Column({ name: 'attachment_id', type: 'bigint', nullable: true })
  attachmentId: string | null;

  @Column({ type: 'varchar', length: 50 })
  status: string;

  @Column({ name: 'reject_reason', type: 'text', nullable: true })
  rejectReason: string | null;

  @Column({ name: 'submitted_at', type: 'timestamp' })
  submittedAt: Date;

  @Column({ name: 'reviewed_at', type: 'timestamp', nullable: true })
  reviewedAt: Date | null;

  @Column({ name: 'reviewed_by', type: 'varchar', length: 100, nullable: true })
  reviewedBy: string | null;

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
