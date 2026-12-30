import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Bull, { Queue, Job } from 'bull';
import { PrismaService } from '../prisma/prisma.service';
import { runWithBypass } from '../tenant/tenant-context';
import { WhatsAppProcessor } from './whatsapp.processor';
import { SmsProcessor } from './sms.processor';
import { EmailProcessor } from './email.processor';
import {
  LEGACY_NOTIFICATION_QUEUES,
  NOTIFICATION_CONCURRENCY,
  TENANT_QUEUE_REFRESH_MS,
  tenantNotificationQueue,
  type NotificationChannel,
} from './queue.constants';

@Injectable()
export class TenantQueueConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TenantQueueConsumer.name);
  private readonly queues = new Map<string, Queue>();
  private readonly redisUrl: string;
  private refreshTimer?: NodeJS.Timeout;
  private syncing = false;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly whatsapp: WhatsAppProcessor,
    private readonly sms: SmsProcessor,
    private readonly email: EmailProcessor,
  ) {
    this.redisUrl = this.config.get<string>('REDIS_URL') ?? 'redis://127.0.0.1:6379';
  }

  async onModuleInit() {
    await this.syncQueues();
    this.refreshTimer = setInterval(() => {
      this.syncQueues().catch((err: unknown) =>
        this.logger.error({ err }, 'Failed to refresh tenant notification queues'),
      );
    }, TENANT_QUEUE_REFRESH_MS);
    this.refreshTimer.unref?.();
  }

  async onModuleDestroy() {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    await Promise.all([...this.queues.values()].map((queue) => queue.close()));
    this.queues.clear();
  }

  private async syncQueues() {
    if (this.syncing) return;
    this.syncing = true;
    try {
      for (const legacy of LEGACY_NOTIFICATION_QUEUES) {
        this.ensureConsumer(legacy.name, legacy.channel);
      }

      const tenants = await runWithBypass(() =>
        this.prisma.tenant.findMany({ select: { id: true } }),
      );

      for (const tenant of tenants) {
        this.ensureConsumer(tenantNotificationQueue('whatsapp', tenant.id), 'whatsapp');
        this.ensureConsumer(tenantNotificationQueue('sms', tenant.id), 'sms');
        this.ensureConsumer(tenantNotificationQueue('email', tenant.id), 'email');
      }
    } finally {
      this.syncing = false;
    }
  }

  private ensureConsumer(queueName: string, channel: NotificationChannel) {
    if (this.queues.has(queueName)) return;

    const queue = new Bull(queueName, this.redisUrl);
    this.queues.set(queueName, queue);

    void queue.process('send', NOTIFICATION_CONCURRENCY, (job: Job) => this.dispatch(channel, job));
    this.logger.log(
      { queue: queueName, channel, concurrency: NOTIFICATION_CONCURRENCY, pid: process.pid },
      'Attached notification consumer',
    );
  }

  private dispatch(channel: NotificationChannel, job: Job) {
    if (channel === 'whatsapp') return this.whatsapp.handleSend(job);
    if (channel === 'sms') return this.sms.handleSend(job);
    return this.email.handleSend(job);
  }
}
