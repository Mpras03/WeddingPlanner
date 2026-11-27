import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { RevokedToken } from '../entities/revoked-token.entity';

@Injectable()
export class TokenRevocationService {
  constructor(
    @InjectRepository(RevokedToken)
    private readonly revokedTokenRepository: Repository<RevokedToken>,
  ) {}

  //=========================== CABUT TOKEN (LOGOUT) ===========================
  // Idempotent: logout dua kali dengan token yang sama tidak error (orIgnore pada primary key jti).
  async revoke(
    jti: string,
    userId: number,
    expiresAtEpochSeconds: number,
  ): Promise<void> {
    const now = new Date();

    await this.revokedTokenRepository
      .createQueryBuilder()
      .insert()
      .values({
        jti,
        userId,
        expiredAt: new Date(expiresAtEpochSeconds * 1000),
        revokedAt: now,
      })
      .orIgnore()
      .execute();

    // Bersihkan baris yang token-nya sudah expired supaya tabel tidak terus membesar.
    await this.revokedTokenRepository.delete({ expiredAt: LessThan(now) });
  }
  //=======================================================================

  //=========================== CEK TOKEN SUDAH DICABUT ===========================
  async isRevoked(jti: string): Promise<boolean> {
    return this.revokedTokenRepository.exists({ where: { jti } });
  }
  //=======================================================================
}
