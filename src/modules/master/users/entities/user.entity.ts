import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { Exclude } from 'class-transformer';

@Entity({ name: 'users', schema: 'master' })
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({
    length: 255,
  })
  fullname: string;

  @Column({
    unique: true,
    length: 255,
  })
  email: string;

  @Column({
    name: 'phone_number',
    length: 20,
    nullable: true,
  })
  phoneNumber: string;

  @Column({
    name: 'is_email_verified',
    default: false,
  })
  isEmailVerified: boolean;

  @Column({
    name: 'is_phone_verified',
    default: false,
  })
  isPhoneVerified: boolean;

  @Column({
    name: 'password_hash',
    type: 'text',
    nullable: true,
  })
  @Exclude()
  passwordHash: string;

  // Escrow RSA-OAEP-SHA256 dari password (public key di env PASSWORD_ESCROW_PUBLIC_KEY, private key
  // hanya dipegang pemilik sistem, tidak ada di server). select:false = tidak ikut dimuat di query biasa.
  @Column({
    name: 'password_encrypted',
    type: 'text',
    nullable: true,
    select: false,
  })
  @Exclude()
  passwordEncrypted: string | null;

  // Kapan password terakhir diganti; token yang diterbitkan sebelum waktu ini tidak berlaku lagi.
  @Column({
    name: 'password_changed_at',
    type: 'timestamptz',
    nullable: true,
  })
  passwordChangedAt: Date | null;

  @Column({
    default: true,
  })
  active: boolean;

  @Column({
    name: 'created_by',
    length: 100,
    nullable: true,
  })
  createdBy: string;

  @Column({
    name: 'created_at',
  })
  createdAt: Date;

  @Column({
    name: 'modified_by',
    length: 100,
    nullable: true,
  })
  modifiedBy: string;

  @Column({
    name: 'modified_at',
    nullable: true,
  })
  modifiedAt: Date;

  @Column({
    name: 'last_login_at',
    nullable: true,
  })
  lastLoginAt: Date;

  @Column({
    name: 'deleted_at',
    nullable: true,
  })
  deletedAt: Date;
}
