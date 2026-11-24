import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { auditContext } from './audit-context';

@Injectable()
export class AuditContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const user = context.switchToHttp().getRequest().user as { operatorId?: number; impersonationSessionId?: number } | undefined;
    const { operatorId, impersonationSessionId } = user ?? {};
    if (!operatorId || !impersonationSessionId) return next.handle();
    return new Observable((subscriber) => auditContext.run(
      { operatorId, impersonationSessionId },
      () => next.handle().subscribe(subscriber),
    ));
  }
}
