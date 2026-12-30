import { Module } from '@nestjs/common';
import { WhatsAppProcessor } from './whatsapp.processor';
import { SmsProcessor } from './sms.processor';
import { EmailProcessor } from './email.processor';
import { TenantQueueConsumer } from './tenant-queue.consumer';
import { WhatsAppService } from '../services/whatsapp.service';
import { SmsService } from '../services/sms.service';
import { EmailService } from '../services/email.service';

export {
  QUEUE_WHATSAPP,
  QUEUE_SMS,
  QUEUE_EMAIL,
  tenantNotificationQueue,
} from './queue.constants';

@Module({
  providers: [
    WhatsAppProcessor,
    SmsProcessor,
    EmailProcessor,
    TenantQueueConsumer,
    WhatsAppService,
    SmsService,
    EmailService,
  ],
  exports: [WhatsAppService, SmsService, EmailService],
})
export class NotificationProcessorsModule {}
