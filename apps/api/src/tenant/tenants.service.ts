import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { EncryptionService } from '../configuration/encryption.service';
import { runWithBypass, runWithTenant } from './tenant-context';

const DEFAULT_TIERS = [
  { name: 'Classic', pointsFrom: 0, pointsTo: 2000, spendFrom: 1, spendTo: 50001, rewardPercentage: 4 },
  { name: 'Silver', pointsFrom: 2001, pointsTo: 5501, spendFrom: 50002, spendTo: 100002, rewardPercentage: 7 },
  { name: 'Gold', pointsFrom: 5502, pointsTo: 20502, spendFrom: 100003, spendTo: 250003, rewardPercentage: 10 },
  { name: 'Platinum', pointsFrom: 20503, pointsTo: null as number | null, spendFrom: 250004, spendTo: null as number | null, rewardPercentage: 15 },
];

@Injectable()
export class TenantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
  ) {}

  async findAll() {
    return runWithBypass(() =>
      this.prisma.tenant.findMany({
        orderBy: { createdAt: 'asc' },
        include: { _count: { select: { users: true } } },
      }),
    );
  }

  async create(input: {
    name: string;
    slug: string;
    adminUsername: string;
    adminPassword: string;
  }) {
    const slug = input.slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    return runWithBypass(async () => {
      const exists = await this.prisma.tenant.findUnique({ where: { slug } });
      if (exists) throw new ConflictException('Client slug already exists');
      const userExists = await this.prisma.user.findUnique({ where: { username: input.adminUsername } });
      if (userExists) throw new ConflictException('Admin username already taken');

      const tenant = await this.prisma.tenant.create({
        data: { name: input.name.trim(), slug, status: 'active' },
      });

      const hash = await bcrypt.hash(input.adminPassword, 10);
      await this.prisma.user.create({
        data: {
          tenantId: tenant.id,
          username: input.adminUsername.trim(),
          passwordHash: hash,
          passwordEncrypted: this.encryption.encrypt(input.adminPassword),
          role: 'admin',
        },
      });

      await runWithTenant(tenant.id, async () => {
        for (const tier of DEFAULT_TIERS) {
          await this.prisma.loyaltyTier.create({ data: { ...tier, tenantId: tenant.id } });
        }
        await this.prisma.whatsappConfig.create({
          data: { tenantId: tenant.id, apiProvider: 'meta', isActive: false },
        });
        await this.prisma.smsConfig.create({
          data: { tenantId: tenant.id, provider: 'twilio', isActive: false },
        });
        await this.prisma.emailConfig.create({
          data: { tenantId: tenant.id, provider: 'smtp', isActive: false },
        });
        await this.prisma.oracleConfig.create({
          data: { tenantId: tenant.id },
        });
      });

      return tenant;
    });
  }

  async update(id: string, data: { name?: string; status?: string }) {
    return runWithBypass(async () => {
      const tenant = await this.prisma.tenant.findUnique({ where: { id } });
      if (!tenant) throw new NotFoundException('Client not found');
      return this.prisma.tenant.update({
        where: { id },
        data: {
          ...(data.name ? { name: data.name.trim() } : {}),
          ...(data.status ? { status: data.status } : {}),
        },
      });
    });
  }

  async createApiKey(tenantId: string, name: string) {
    return runWithBypass(async () => {
      const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
      if (!tenant) throw new NotFoundException('Client not found');
      const raw = `lp_${randomBytes(24).toString('hex')}`;
      const keyHash = createHash('sha256').update(raw).digest('hex');
      const row = await this.prisma.tenantApiKey.create({
        data: {
          tenantId,
          name: name.trim() || 'Default',
          keyHash,
          keyPrefix: raw.slice(0, 10),
        },
      });
      return { id: row.id, name: row.name, keyPrefix: row.keyPrefix, apiKey: raw };
    });
  }

  async listApiKeys(tenantId: string) {
    return runWithBypass(() =>
      this.prisma.tenantApiKey.findMany({
        where: { tenantId, revokedAt: null },
        select: { id: true, name: true, keyPrefix: true, lastUsedAt: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    );
  }

  async revokeApiKey(tenantId: string, id: string) {
    return runWithBypass(async () => {
      const key = await this.prisma.tenantApiKey.findFirst({ where: { id, tenantId } });
      if (!key) throw new NotFoundException('API key not found');
      await this.prisma.tenantApiKey.update({ where: { id }, data: { revokedAt: new Date() } });
      return { success: true };
    });
  }

  async resolveApiKey(rawKey: string): Promise<string | null> {
    const keyHash = createHash('sha256').update(rawKey).digest('hex');
    const row = await runWithBypass(() =>
      this.prisma.tenantApiKey.findFirst({
        where: { keyHash, revokedAt: null },
        select: { id: true, tenantId: true },
      }),
    );
    if (!row) return null;
    await runWithBypass(() =>
      this.prisma.tenantApiKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } }),
    );
    return row.tenantId;
  }
}
