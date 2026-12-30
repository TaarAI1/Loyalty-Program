import { AsyncLocalStorage } from 'async_hooks';

export interface TenantStore {
  tenantId: string | null;
  bypass: boolean;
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

export function runWithTenant<T>(tenantId: string, fn: () => T | Promise<T>): Promise<T> {
  return tenantAls.run({ tenantId, bypass: false }, async () => await fn());
}

export function runWithBypass<T>(fn: () => T | Promise<T>): Promise<T> {
  return tenantAls.run({ tenantId: null, bypass: true }, async () => await fn());
}

export const DEFAULT_TENANT_ID = '00000000-0000-4000-8000-000000000001';
