import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../../modules/master/auth/strategies/jwt.strategy';
import { CallerContextService } from './caller-context.service';

// Dipasang SETELAH JwtAuthGuard (request.user sudah terisi) untuk route master yang hanya boleh
// diakses admin, mis. @UseGuards(JwtAuthGuard, AdminGuard). Module pemakainya wajib meng-import
// CallerContextModule.
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly callerContextService: CallerContextService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const user = request.user as AuthenticatedUser | undefined;
    await this.callerContextService.assertAdmin(user?.userId ?? null);
    return true;
  }
}
