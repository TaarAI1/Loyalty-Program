export const QUEUE_WHATSAPP = 'notifications.whatsapp';
export const QUEUE_SMS = 'notifications.sms';
export const QUEUE_EMAIL = 'notifications.email';

export type NotificationChannel = 'whatsapp' | 'sms' | 'email';

export function tenantNotificationQueue(channel: NotificationChannel, tenantId: string): string {
  return `notifications.${channel}.${tenantId}`;
}

export const NOTIFICATION_CONCURRENCY = 5;
export const TENANT_QUEUE_REFRESH_MS = 10_000;

export const LEGACY_NOTIFICATION_QUEUES: Array<{ channel: NotificationChannel; name: string }> = [
  { channel: 'whatsapp', name: QUEUE_WHATSAPP },
  { channel: 'sms', name: QUEUE_SMS },
  { channel: 'email', name: QUEUE_EMAIL },
];
