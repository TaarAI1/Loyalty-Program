import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { applyTenantMiddleware } from '../tenant/tenant-prisma';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super();
    applyTenantMiddleware(this);
  }

  async onModuleInit() {
    await this.$connect();
    this.logger.log('Worker database connected');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
