export type TenantLicenseFields = {
  status: string;
  licenseStartsAt?: Date | null;
  licenseEndsAt?: Date | null;
};

export function isTenantOperational(tenant: TenantLicenseFields | null | undefined, now = new Date()): boolean {
  if (!tenant) return false;
  if (tenant.status !== 'active') return false;
  if (tenant.licenseStartsAt && tenant.licenseStartsAt.getTime() > now.getTime()) return false;
  if (tenant.licenseEndsAt && tenant.licenseEndsAt.getTime() < now.getTime()) return false;
  return true;
}
