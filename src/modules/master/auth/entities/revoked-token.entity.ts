import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

// Daftar JWT yang sudah di-logout sebelum masa berlakunya habis.
// Baris boleh dihapus setelah expired_at lewat karena token tersebut sudah ditolak oleh pengecekan exp.
@Entity({ name: 'revoked_tokens', schema: 'master' })
export class RevokedToken {

  @PrimaryColumn({
    length: 36,
  })
  jti: string;

  @Column({
    name: 'user_id',
    type: 'bigint',
  })
  userId: number;

  @Index('idx_revoked_tokens_expired_at')
  @Column({
    name: 'expired_at',
    type: 'timestamptz',
  })
  expiredAt: Date;

  @Column({
    name: 'revoked_at',
    type: 'timestamptz',
  })
  revokedAt: Date;
}
