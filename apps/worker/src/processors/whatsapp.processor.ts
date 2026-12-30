import { Injectable, Logger } from '@nestjs/common';
import { Job } from 'bull';
import { WhatsAppService } from '../services/whatsapp.service';
import { WhatsAppJobPayload } from '@loyalty/shared';
import { DEFAULT_TENANT_ID, runWithTenant } from '../tenant/tenant-context';

@Injectable()
export class WhatsAppProcessor {
  private readonly logger = new Logger(WhatsAppProcessor.name);

  constructor(private readonly whatsappService: WhatsAppService) {}

  async handleSend(job: Job<WhatsAppJobPayload>) {
    this.logger.log(
      { jobId: job.id, to: job.data.to, template: job.data.templateName, attemptsMade: job.attemptsMade, tenantId: job.data.tenantId },
      'Processing WhatsApp job',
    );

    try {
      await runWithTenant(job.data.tenantId ?? DEFAULT_TENANT_ID, () => this.whatsappService.send(job.data));
      this.logger.log({ jobId: job.id, to: job.data.to }, 'WhatsApp job completed');
    } catch (err) {
      this.logger.error(
        { jobId: job.id, to: job.data.to, attemptsMade: job.attemptsMade, err },
        'WhatsApp job failed',
      );
      throw err;
    }
  }
}
