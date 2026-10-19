import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { TokenRevocationService } from '../token/token-revocation.service';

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
  ) {
    super({
      jwtFromRequest:
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey:
        configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: any): Promise<AuthenticatedUser> {
    // Token lama (sebelum fitur logout) tidak punya jti sehingga tidak bisa dicabut — tolak,
    // user cukup login ulang sekali untuk mendapat token baru.
    if (!payload.jti) {
      throw new UnauthorizedException('Sesi tidak valid, silakan login kembali');
    }

    if (await this.tokenRevocationService.isRevoked(payload.jti)) {
      throw new UnauthorizedException('Sesi sudah berakhir, silakan login kembali');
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
