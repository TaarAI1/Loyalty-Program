import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_TENANT_ID, PLATFORM_ADMIN_ROLE, TENANT_HEADER } from './tenant.constants';
import { runWithBypass, tenantAls } from './tenant-context';
import { isTenantOperational } from './tenant-license';
import { verifySurveySignature } from './survey-token';

@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest();
    return new Observable((subscriber) => {
      this.resolve(req)
        .then((store) => {
          // Bind tenant context to the rest of this request. Prisma executes lazily,
          // so a short-lived ALS.run() around subscribe() can drop the store.
          tenantAls.enterWith(store);
          next.handle().subscribe(subscriber);
        })
        .catch((err) => subscriber.error(err));
    });
  }

  private async resolve(req: {
    user?: { id: number; role: string; tenantId?: string | null };
    query?: Record<string, string>;
    body?: Record<string, unknown>;
    headers?: Record<string, string | string[] | undefined>;
    url?: string;
    routerPath?: string;
  }) {
    const user = req.user;
    if (user?.role === PLATFORM_ADMIN_ROLE) {
      const header = headerValue(req.headers?.[TENANT_HEADER]);
      if (header) {
        await this.assertTenantExists(header);
        return { tenantId: header, bypass: false, role: user.role };
      }
      return { tenantId: null, bypass: true, role: user.role };
    }

    if (user?.tenantId) {
      await this.assertTenant(user.tenantId);
      return { tenantId: user.tenantId, bypass: false, role: user.role };
    }

    const publicTenant = await this.resolvePublicTenant(req);
    if (publicTenant) {
      return { tenantId: publicTenant, bypass: false };
    }

    const apiTenant = await this.resolveApiKeyTenant(req);
    if (apiTenant) {
      return { tenantId: apiTenant, bypass: false };
    }

    // Login, health, and other unauthenticated non-tenant routes.
    return { tenantId: null, bypass: true };
  }

  private async resolvePublicTenant(req: {
    query?: Record<string, string>;
    body?: Record<string, unknown>;
    url?: string;
  }): Promise<string | null> {
    const url = req.url ?? '';
    const pairing =
      req.query?.['code'] ||
      req.query?.['pairingCode'] ||
      (typeof req.body?.['pairingCode'] === 'string' ? req.body['pairingCode'] : null) ||
      (typeof req.body?.['deviceCode'] === 'string' ? req.body['deviceCode'] : null);

    if (url.includes('/forms/kiosk/') && !pairing && url.includes('lookup-customer')) {
      throw new ForbiddenException('Kiosk pairing code is required');
    }

    if (pairing && url.includes('/forms/kiosk/')) {
      const device = await runWithBypass(() =>
        this.prisma.device.findFirst({
          where: { pairingCode: String(pairing).toUpperCase() },
          select: { tenantId: true },
        }),
      );
      if (!device) return null;
      return device.tenantId;
    }

    if (url.includes('/forms/web/')) {
      const tenantId = req.query?.['tenant_id'] || (typeof req.body?.['tenantId'] === 'string' ? req.body['tenantId'] : null);
      const retailproId = req.query?.['retailpro_id'] || (typeof req.body?.['retailproId'] === 'string' ? req.body['retailproId'] : '');
      const transactionId =
        req.query?.['transaction_id'] || (typeof req.body?.['transactionId'] === 'string' ? req.body['transactionId'] : '');
      const sig = req.query?.['sig'] || (typeof req.body?.['sig'] === 'string' ? req.body['sig'] : '');
      // Legacy survey links issued before multi-client support belong to the original client.
      if (!tenantId || !sig) {
        await this.assertTenant(DEFAULT_TENANT_ID);
        return DEFAULT_TENANT_ID;
      }
      if (!verifySurveySignature(String(tenantId), String(retailproId ?? ''), String(transactionId ?? ''), String(sig))) {
        throw new ForbiddenException('Survey link is invalid');
      }
      await this.assertTenant(String(tenantId));
      return String(tenantId);
    }

    return null;
  }

  private async resolveApiKeyTenant(req: {
    url?: string;
    headers?: Record<string, string | string[] | undefined>;
  }): Promise<string | null> {
    const url = req.url ?? '';
    if (!url.includes('/configuration/send-email')) return null;
    const rawAuth = headerValue(req.headers?.['authorization']);
    const rawKey = headerValue(req.headers?.['x-api-key']) ?? rawAuth?.replace(/^Bearer\s+/i, '');
    if (!rawKey) return null;

    const keyHash = createHash('sha256').update(rawKey).digest('hex');
    const row = await runWithBypass(() =>
      this.prisma.tenantApiKey.findFirst({
        where: { keyHash, revokedAt: null },
        select: { tenantId: true },
      }),
    );
    if (row) return row.tenantId;

    const envKey = process.env['API_KEY'];
    if (envKey && rawKey === envKey) return DEFAULT_TENANT_ID;
    return null;
  }

  private async assertTenantExists(tenantId: string) {
    const tenant = await runWithBypass(() =>
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } }),
    );
    if (!tenant) {
      throw new ForbiddenException('Client is inactive or not found');
    }
  }

  private async assertTenant(tenantId: string) {
    const tenant = await runWithBypass(() =>
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, status: true, licenseStartsAt: true, licenseEndsAt: true },
      }),
    );
    if (!isTenantOperational(tenant)) {
      throw new ForbiddenException('Client is inactive or not found');
    }
  }
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}
