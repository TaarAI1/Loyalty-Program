import { TierName, NotificationChannel, NotificationStatus } from './enums';

export interface TierInfo {
  id: number;
  name: TierName;
  rewardPercentage: number;
  pointsFrom: number;
  pointsTo: number | null;
  spendFrom: number;
  spendTo: number | null;
  benefits?: Record<string, unknown>;
}

export interface CustomerSummary {
  id: string;
  name: string;
  mobileNumber: string;
  countryCode: string;
  email?: string;
  tier: TierInfo;
  totalPoints: number;
  lifetimePoints: number;
  lifetimeSale: number;
  lastVisitDate?: Date;
  isActive: boolean;
}

export interface TransactionSummary {
  id: string;
  retailproTransactionId: string;
  transactionDate: Date;
  saleAmount: number;
  pointsEarned: number;
  pointsRedeemed: number;
  redemptionAmount: number;
  receiptNo?: string;
  store: string;
  region: string;
  outlet?: string;
  status: string;
}

export interface PointsLedgerEntry {
  id: number;
  customerId: string;
  transactionId?: string;
  pointsChange: number;
  runningBalance: number;
  reason: string;
  referenceId?: string;
  createdAt: Date;
}

export interface NotificationLogEntry {
  id: number;
  customerId?: string;
  type: string;
  channel: NotificationChannel;
  recipient: string;
  content?: string;
  status: NotificationStatus;
  errorMessage?: string;
  sentAt: Date;
}

export interface DashboardMetrics {
  totalCustomers: number;
  totalPointsIssued: number;
  totalPointsRedeemed: number;
  redemptionRate: number;
  activeTiers: number;
  transactionsToday: number;
  revenueToday: number;
}

export interface PointsTrendDataPoint {
  date: string;
  pointsEarned: number;
  pointsRedeemed: number;
  transactions: number;
}

export interface TierDistributionItem {
  tier: TierName;
  count: number;
  percentage: number;
}

// BullMQ job payloads
export interface WhatsAppJobPayload {
  tenantId?: string;
  to: string;
  templateName: string;
  customerName: string;
  vars?: Record<string, string>;
  customerId?: string;
  notificationType?: string;
  existingLogId?: string; // BigInt serialized as string — update existing log on resend
  manualSend?: boolean;  // disables Bull retries for manual sends (prevents 3x duplicate logs)
}

export interface SMSJobPayload {
  tenantId?: string;
  to: string;
  message: string;
  customerId?: string;
  notificationType?: string;
  existingLogId?: string;
}

export interface EmailJobPayload {
  tenantId?: string;
  to: string;
  subject: string;
  html: string;
  customerId?: string;
  notificationType?: string;
  existingLogId?: string;
  /** Optional From overrides (must be allowed by SMTP provider) */
  fromEmail?: string;
  fromName?: string;
}

