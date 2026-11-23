export class MemoryOfflineStorage { values: Map<string, string>; getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void; }
export interface OfflineOperation { method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; url: string; data?: unknown; idempotencyKey: string; headers?: Record<string, string>; params?: unknown; attempts?: number; }
export interface OfflineStore { queue(tenant: string): OfflineOperation[]; saveQueue(tenant: string, queue: OfflineOperation[]): void; clearTenant(tenant: string): void; }
export function createOfflineStore(storage?: Storage | MemoryOfflineStorage, now?: () => number): OfflineStore;
export function flushMutations(store: OfflineStore, tenant: string, send: (operation: OfflineOperation) => Promise<void>): Promise<{ status: 'synced' | 'conflict' | 'retry'; operation?: OfflineOperation }>;
export function tenantScope(user: { id?: number; restauranteId?: number } | null | undefined): string | null;

declare global { interface Window { __kaizenOfflineStore: OfflineStore; } }
