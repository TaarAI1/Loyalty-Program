export const QUEUE_WHATSAPP = 'notifications.whatsapp';
export const QUEUE_SMS = 'notifications.sms';
export const QUEUE_EMAIL = 'notifications.email';

export type NotificationChannel = 'whatsapp' | 'sms' | 'email';

export function tenantNotificationQueue(channel: NotificationChannel, tenantId: string): string {
  return `notifications.${channel}.${tenantId}`;
}

export const NOTIFICATION_JOB_OPTIONS = {
  removeOnComplete: 100,
  removeOnFail: 500,
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 2000 },
};
