import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import {
  DEFAULT_TENANT_ID,
  DEFAULT_TENANT_NAME,
  DEFAULT_TENANT_SLUG,
  PLATFORM_ADMIN_ROLE,
} from '../tenant/tenant.constants';
import { runWithBypass } from '../tenant/tenant-context';
import { defaultLicenseWindow, isTenantOperational } from '../tenant/tenant-license';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async login(username: string, password: string, portal: 'admin' | 'client' = 'client') {
    const user = await runWithBypass(() =>
      this.prisma.user.findUnique({
        where: { username },
        include: {
          tenant: { select: { id: true, name: true, slug: true, status: true, licenseStartsAt: true, licenseEndsAt: true } },
        },
      }),
    );
    if (!user || !user.isActive) throw new UnauthorizedException('Invalid credentials');

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    if (portal === 'admin' && user.role !== PLATFORM_ADMIN_ROLE) {
      throw new UnauthorizedException('This account cannot sign in to the admin portal');
    }
    if (portal === 'client' && user.role === PLATFORM_ADMIN_ROLE) {
      throw new UnauthorizedException('Platform users must sign in at the admin portal');
    }
    if (user.tenant && !isTenantOperational(user.tenant)) {
      throw new UnauthorizedException('This client account is inactive');
    }

    const payload = {
      sub: user.id,
      username: user.username,
      role: user.role,
      tenantId: user.tenantId,
    };
    const token = this.jwt.sign(payload);
    return {
      access_token: token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        tenantId: user.tenantId,
        tenantName: user.tenant?.name ?? null,
        tenantSlug: user.tenant?.slug ?? null,
      },
    };
  }

  async seedDefaultAdmin() {
    await runWithBypass(async () => {
      await this.prisma.tenant.upsert({
        where: { id: DEFAULT_TENANT_ID },
        update: {},
        create: {
          id: DEFAULT_TENANT_ID,
          name: DEFAULT_TENANT_NAME,
          slug: DEFAULT_TENANT_SLUG,
          status: 'active',
          ...defaultLicenseWindow(),
        },
      });

      const exists = await this.prisma.user.findUnique({ where: { username: 'admin' } });
      if (!exists) {
        const hash = await bcrypt.hash('admin123', 10);
        await this.prisma.user.create({
          data: {
            tenantId: DEFAULT_TENANT_ID,
            username: 'admin',
            passwordHash: hash,
            role: 'admin',
          },
        });
      } else if (!exists.tenantId) {
        await this.prisma.user.update({
          where: { id: exists.id },
          data: { tenantId: DEFAULT_TENANT_ID },
        });
      }

      const platform = await this.prisma.user.findUnique({ where: { username: 'platform' } });
      if (!platform) {
        const hash = await bcrypt.hash(process.env['PLATFORM_ADMIN_PASSWORD'] ?? 'platform123', 10);
        await this.prisma.user.create({
          data: {
            username: 'platform',
            passwordHash: hash,
            role: PLATFORM_ADMIN_ROLE,
            tenantId: null,
          },
        });
      }
    });
  }
}
