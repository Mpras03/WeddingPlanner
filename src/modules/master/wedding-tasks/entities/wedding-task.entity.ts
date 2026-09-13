import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CustomerProfile } from '../../customer-profile/entities/customer-profile.entity';
import { Order } from '../../../public/orders/entities/order.entity';
import { WeddingTaskSubtask } from './wedding-task-subtask.entity';

@Entity({ name: 'wedding_tasks', schema: 'master' })
export class WeddingTask {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @ManyToOne(() => CustomerProfile)
  @JoinColumn({ name: 'customer_id' })
  customer: CustomerProfile;

  // Link opsional ke order in-platform — beda dari kolom externalVendor (untuk vendor di luar
  // aplikasi). ON DELETE SET NULL karena order boleh saja "hilang" dari sudut pandang tugas ini
  // tanpa mempengaruhi tugasnya sendiri.
  @ManyToOne(() => Order, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'order_id' })
  order: Order | null;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 50 })
  category: string;

  @Column({ type: 'text', nullable: true })
  guide: string | null;

  @Column({ name: 'days_before_event', type: 'int', nullable: true })
  daysBeforeEvent: number | null;

  @Column({ name: 'due_date', type: 'date', nullable: true })
  dueDate: string | null;

  @Column({ name: 'custom_due', type: 'boolean', default: false })
  customDue: boolean;

  @Column({ type: 'boolean', default: false })
  important: boolean;

  @Column({ type: 'varchar', length: 20, default: 'TODO' })
  status: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  assignee: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({
    name: 'external_vendor',
    type: 'varchar',
    length: 300,
    nullable: true,
  })
  externalVendor: string | null;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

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

  @OneToMany(() => WeddingTaskSubtask, (subtask) => subtask.task, {
    cascade: true,
    orphanedRowAction: 'delete',
  })
  subtasks: WeddingTaskSubtask[];
}
