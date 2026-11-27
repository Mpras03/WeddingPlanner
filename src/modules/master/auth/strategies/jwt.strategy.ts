import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { TokenRevocationService } from '../token/token-revocation.service';
import { UsersService } from '../../users/users.service';

export interface AuthenticatedUser {
  userId: number;
  username?: string;
  name?: string;
  jti: string;
  exp: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly tokenRevocationService: TokenRevocationService,
    private readonly usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
      // Pin algoritma: token dengan alg lain (mis. "none"/RS256 hasil confusion) ditolak.
      algorithms: ['HS256'],
    });
  }

  async validate(payload: any): Promise<AuthenticatedUser> {
    // Token lama (sebelum fitur logout) tidak punya jti sehingga tidak bisa dicabut — tolak,
    // user cukup login ulang sekali untuk mendapat token baru.
    if (!payload.jti) {
      throw new UnauthorizedException(
        'Sesi tidak valid, silakan login kembali',
      );
    }

    if (await this.tokenRevocationService.isRevoked(payload.jti)) {
      throw new UnauthorizedException(
        'Sesi sudah berakhir, silakan login kembali',
      );
    }

    // Status akun dicek di setiap request supaya deaktivasi/penghapusan akun oleh admin langsung berlaku
    // dan sesi lama mati begitu password diganti/di-reset (token diterbitkan sebelum passwordChangedAt).
    const state = await this.usersService.findAuthState(Number(payload.sub));
    if (!state || !state.active || state.deletedAt) {
      throw new UnauthorizedException(
        'Akun tidak aktif, silakan hubungi admin',
      );
    }
    if (state.passwordChangedAt) {
      // iat dalam detik; dibandingkan pada presisi detik agar token yang baru diterbitkan di detik yang sama
      // dengan penggantian password tidak ikut ditolak.
      const changedAtSeconds = Math.floor(
        new Date(state.passwordChangedAt).getTime() / 1000,
      );
      if (Number(payload.iat) < changedAtSeconds) {
        throw new UnauthorizedException(
          'Password telah diganti, silakan login kembali',
        );
      }
    }

    return {
      userId: payload.sub,
      username: payload.username,
      name: payload.name,
      jti: payload.jti,
      exp: payload.exp,
    };
  }
}
