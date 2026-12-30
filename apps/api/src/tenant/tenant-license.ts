export type TenantLicenseFields = {
  status: string;
  licenseStartsAt?: Date | null;
  licenseEndsAt?: Date | null;
};

export function normalizeTenantStatus(status: string | null | undefined): 'active' | 'inactive' {
  return status === 'active' ? 'active' : 'inactive';
}

export function isLicenseExpired(endsAt: Date | null | undefined, now = new Date()): boolean {
  return !!endsAt && endsAt.getTime() < now.getTime();
}

export function isLicenseNotStarted(startsAt: Date | null | undefined, now = new Date()): boolean {
  return !!startsAt && startsAt.getTime() > now.getTime();
}

export function isTenantOperational(tenant: TenantLicenseFields | null | undefined, now = new Date()): boolean {
  if (!tenant) return false;
  if (normalizeTenantStatus(tenant.status) !== 'active') return false;
  if (isLicenseNotStarted(tenant.licenseStartsAt, now)) return false;
  if (isLicenseExpired(tenant.licenseEndsAt, now)) return false;
  return true;
}

export function effectiveTenantStatus(tenant: TenantLicenseFields, now = new Date()): 'active' | 'inactive' {
  return isTenantOperational(tenant, now) ? 'active' : 'inactive';
}

export function defaultLicenseWindow(from = new Date()): { licenseStartsAt: Date; licenseEndsAt: Date } {
  const licenseStartsAt = new Date(from);
  const licenseEndsAt = new Date(from);
  licenseEndsAt.setFullYear(licenseEndsAt.getFullYear() + 1);
  return { licenseStartsAt, licenseEndsAt };
}
