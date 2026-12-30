import { Injectable, Logger } from '@nestjs/common';
import { Job } from 'bull';
import { SmsService } from '../services/sms.service';
import { SMSJobPayload } from '@loyalty/shared';
import { DEFAULT_TENANT_ID, runWithTenant } from '../tenant/tenant-context';

@Injectable()
export class SmsProcessor {
  private readonly logger = new Logger(SmsProcessor.name);

  constructor(private readonly smsService: SmsService) {}

  async handleSend(job: Job<SMSJobPayload>) {
    this.logger.log(
      { jobId: job.id, to: job.data.to, attemptsMade: job.attemptsMade, tenantId: job.data.tenantId },
      'Processing SMS job',
    );

    try {
      await runWithTenant(job.data.tenantId ?? DEFAULT_TENANT_ID, () => this.smsService.send(job.data));
      this.logger.log({ jobId: job.id, to: job.data.to }, 'SMS job completed');
    } catch (err) {
      this.logger.error({ jobId: job.id, to: job.data.to, err }, 'SMS job failed');
      throw err;
    }
  }
}
