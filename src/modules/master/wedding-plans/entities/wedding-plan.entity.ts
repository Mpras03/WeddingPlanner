import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CustomerProfile } from '../../customer-profile/entities/customer-profile.entity';

@Entity({ name: 'wedding_plans', schema: 'master' })
export class WeddingPlan {
  @PrimaryGeneratedColumn()
  id: number;

  @OneToOne(() => CustomerProfile)
  @JoinColumn({ name: 'customer_id' })
  customer: CustomerProfile;

  @Column({ type: 'boolean', default: false })
  traditional: boolean;

  @Column({ type: 'boolean', default: false })
  outdoor: boolean;

  @Column({ name: 'use_wo', type: 'boolean', default: false })
  useWo: boolean;

  @Column({ name: 'auto_reschedule', type: 'boolean', default: true })
  autoReschedule: boolean;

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
