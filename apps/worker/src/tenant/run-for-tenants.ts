import { PrismaService } from '../prisma/prisma.service';
import { runWithBypass, runWithTenant } from './tenant-context';

export async function runForEachTenant(
  prisma: PrismaService,
  fn: (tenantId: string) => Promise<void>,
): Promise<void> {
  const tenants = await runWithBypass(() =>
    prisma.tenant.findMany({ where: { status: 'active' }, select: { id: true } }),
  );
  for (const tenant of tenants) {
    await runWithTenant(tenant.id, () => fn(tenant.id));
  }
}
