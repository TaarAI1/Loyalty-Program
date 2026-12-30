import { AsyncLocalStorage } from 'async_hooks';

export interface TenantStore {
  tenantId: string | null;
  bypass: boolean;
  role?: string;
}

export const tenantAls = new AsyncLocalStorage<TenantStore>();

export function getTenantStore(): TenantStore | undefined {
  return tenantAls.getStore();
}

export function getTenantId(): string | null {
  return tenantAls.getStore()?.tenantId ?? null;
}

export function requireTenantId(): string {
  const tenantId = getTenantId();
  if (!tenantId) {
    throw new Error('Tenant context is required for this operation');
  }
  return tenantId;
}

export function isTenantBypassed(): boolean {
  return tenantAls.getStore()?.bypass === true;
}

export function runWithTenant<T>(
  tenantId: string,
  fn: () => T | Promise<T>,
  role?: string,
): Promise<T> {
  // Await inside ALS. Prisma promises are lazy and otherwise execute after run() ends.
  return tenantAls.run({ tenantId, bypass: false, role }, async () => await fn());
}

export function runWithBypass<T>(fn: () => T | Promise<T>): Promise<T> {
  return tenantAls.run({ tenantId: null, bypass: true }, async () => await fn());
}
