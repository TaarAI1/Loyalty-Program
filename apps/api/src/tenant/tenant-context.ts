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

export function runWithTenant<T>(tenantId: string, fn: () => T, role?: string): T {
  return tenantAls.run({ tenantId, bypass: false, role }, fn);
}

export function runWithBypass<T>(fn: () => T): T {
  return tenantAls.run({ tenantId: null, bypass: true }, fn);
}
