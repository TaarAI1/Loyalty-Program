import { Global, Module } from '@nestjs/common';
import { QueueService } from './queue.service';

export {
  QUEUE_WHATSAPP,
  QUEUE_SMS,
  QUEUE_EMAIL,
  tenantNotificationQueue,
} from './queue.constants';

@Global()
@Module({
  providers: [QueueService],
  exports: [QueueService],
})
export class QueueModule {}
