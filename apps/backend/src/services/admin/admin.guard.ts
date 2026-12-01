// /home/z/my-project/netamplify-app/apps/backend/src/services/admin/admin.guard.ts
// NetAmplify — AdminGuard (M8 admin panel, additive).
//
// Extends JwtAuthGuard: first authenticates the JWT (super), then requires
// role === 'ADMIN' on the fresh user record that JwtStrategy.validate()
// attached to the guard pipeline. Non-admins get 403 (FORBIDDEN) via the
// standard ServiceError → errorMapper envelope; unauthenticated users
// still get 401 from the base guard.

import { Injectable, ExecutionContext, Logger } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ServiceError } from '@netamplify/nestjs-libraries/services/error.mapper';

@Injectable()
export class AdminGuard extends JwtAuthGuard {
  private readonly _logger = new Logger('AdminGuard');

  handleRequest<TUser = unknown>(
    err: unknown,
    user: unknown,
    info: unknown,
    context: ExecutionContext,
    status?: unknown
  ): TUser {
    // 1. Let the base guard authenticate (throws 401 ServiceError on failure)
    const authenticated = super.handleRequest<TUser>(err, user, info, context, status);

    // 2. Role check on the validated user (fresh from DB by JwtStrategy)
    const role = (user as { role?: string } | undefined)?.role;
    if (role !== 'ADMIN') {
      const req = context.switchToHttp().getRequest();
      const method = req?.method || '?';
      const url = req?.url || '?';
      this._logger.warn(`${method} ${url} → 403 (role=${role ?? 'none'})`);
      throw new ServiceError('FORBIDDEN', 'Admin access required');
    }
    return authenticated;
  }
}
