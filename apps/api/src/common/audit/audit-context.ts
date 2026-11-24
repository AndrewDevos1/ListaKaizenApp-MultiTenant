import { AsyncLocalStorage } from 'node:async_hooks';

export interface AuditContext {
  operatorId: number;
  impersonationSessionId: number;
}

export const auditContext = new AsyncLocalStorage<AuditContext>();
