import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Bull, { Queue } from 'bull';
import {
  WhatsAppJobPayload,
  SMSJobPayload,
  EmailJobPayload,
} from '@loyalty/shared';
import {
  NOTIFICATION_JOB_OPTIONS,
  tenantNotificationQueue,
} from './queue.constants';
import { requireTenantId } from '../tenant/tenant-context';

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly queues = new Map<string, Queue>();
  private readonly redisUrl: string;

  constructor(private readonly config: ConfigService) {
    this.redisUrl = this.config.get<string>('REDIS_URL') ?? 'redis://127.0.0.1:6379';
  }

  async enqueueWhatsApp(payload: WhatsAppJobPayload, opts?: { delay?: number }) {
    const tenantId = payload.tenantId ?? requireTenantId();
    const job = await this.getQueue('whatsapp', tenantId).add(
      'send',
      { ...payload, tenantId },
      {
        delay: opts?.delay,
        attempts: payload.manualSend ? 1 : 3, // no retries for manual sends — prevents duplicate log entries
        backoff: { type: 'exponential', delay: 2000 },
      },
    );
    this.logger.log(
      { jobId: job.id, to: payload.to, template: payload.templateName, tenantId, queue: tenantNotificationQueue('whatsapp', tenantId) },
      'WhatsApp job enqueued',
    );
    return job.id;
  }

  async enqueueSMS(payload: SMSJobPayload, opts?: { delay?: number }) {
    const tenantId = payload.tenantId ?? requireTenantId();
    const job = await this.getQueue('sms', tenantId).add(
      'send',
      { ...payload, tenantId },
      {
        delay: opts?.delay,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
      },
    );
    this.logger.log({ jobId: job.id, to: payload.to, tenantId }, 'SMS job enqueued');
    return job.id;
  }

  async enqueueEmail(payload: EmailJobPayload, opts?: { delay?: number }) {
    const tenantId = payload.tenantId ?? requireTenantId();
    const job = await this.getQueue('email', tenantId).add(
      'send',
      { ...payload, tenantId },
      {
        delay: opts?.delay,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
      },
    );
    this.logger.log({ jobId: job.id, to: payload.to, tenantId }, 'Email job enqueued');
    return job.id;
  }

  async onModuleDestroy() {
    await Promise.all([...this.queues.values()].map((queue) => queue.close()));
    this.queues.clear();
  }

  private getQueue(channel: 'whatsapp' | 'sms' | 'email', tenantId: string): Queue {
    const name = tenantNotificationQueue(channel, tenantId);
    let queue = this.queues.get(name);
    if (!queue) {
      queue = new Bull(name, this.redisUrl, { defaultJobOptions: NOTIFICATION_JOB_OPTIONS });
      this.queues.set(name, queue);
    }
    return queue;
  }
}
