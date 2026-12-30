import { PrismaService } from '../prisma/prisma.service';
import { runWithBypass, runWithTenant } from './tenant-context';
import { isTenantOperational } from './tenant-license';

export async function runForEachTenant(
  prisma: PrismaService,
  fn: (tenantId: string) => Promise<void>,
): Promise<void> {
  const tenants = await runWithBypass(() =>
    prisma.tenant.findMany({
      where: { status: 'active' },
      select: { id: true, status: true, licenseStartsAt: true, licenseEndsAt: true },
    }),
  );
  for (const tenant of tenants) {
    if (!isTenantOperational(tenant)) continue;
    await runWithTenant(tenant.id, () => fn(tenant.id));
  }
}
