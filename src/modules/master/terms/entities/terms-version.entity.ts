import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { TermsType } from '../terms-type.enum';

// Satu baris = satu versi dokumen S&K. Versi yang sudah dibuat tidak pernah diubah isinya
// (bukti persetujuan user merujuk ke baris ini); revisi selalu dibuat sebagai versi baru.
@Entity({ name: 'terms_versions', schema: 'master' })
export class TermsVersion {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'terms_type', type: 'varchar', length: 20 })
  termsType: TermsType;

  @Column({ type: 'varchar', length: 20 })
  version: string;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  // Format blok sama dengan yang dirender FE: { kind: 'paragraph' | 'table', text?, rows? }
  @Column({ type: 'jsonb' })
  content: TermsBlock[];

  // sha256 dari { title, content } (lihat terms-hash.ts) — bukti teks persis yang disetujui
  @Column({ name: 'content_hash', type: 'varchar', length: 64 })
  contentHash: string;

  @Column({ name: 'effective_at', type: 'timestamp' })
  effectiveAt: Date;

  @Column({ name: 'is_active', type: 'boolean', default: false })
  isActive: boolean;

  @Column({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @Column({ name: 'created_by', type: 'int', nullable: true })
  createdBy: number | null;
}

export interface TermsBlock {
  kind: 'paragraph' | 'table';
  text?: string;
  rows?: string[][];
}
