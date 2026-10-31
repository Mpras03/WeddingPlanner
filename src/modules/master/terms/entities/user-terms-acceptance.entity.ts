import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { TermsVersion } from './terms-version.entity';

// Log persetujuan S&K — hanya di-insert, tidak pernah di-update/dihapus.
@Entity({ name: 'user_terms_acceptances', schema: 'master' })
export class UserTermsAcceptance {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @Column({ name: 'terms_version_id', type: 'int' })
  termsVersionId: number;

  @ManyToOne(() => TermsVersion)
  @JoinColumn({ name: 'terms_version_id' })
  termsVersion: TermsVersion;

  @Column({ name: 'accepted_at', type: 'timestamp' })
  acceptedAt: Date;

  @Column({ name: 'ip_address', type: 'varchar', length: 45, nullable: true })
  ipAddress: string | null;

  @Column({ name: 'user_agent', type: 'text', nullable: true })
  userAgent: string | null;
}
