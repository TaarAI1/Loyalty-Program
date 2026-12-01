import { z } from 'zod';
import { optionalEmailSchema, phoneNumberSchema } from './validation';

// ── Webhook: DCS Item ─────────────────────────────────────────────────────────
export const DcsItemSchema = z.object({
  dname:      z.string().optional(),
  cname:      z.string().optional(),
  sname:      z.string().optional(),
  dscname:    z.string().optional(),
  categories: z.string().optional(),
  typo:       z.string().optional(),
});
export type DcsItemDto = z.infer<typeof DcsItemSchema>;

// ── Webhook: Transaction Item ──────────────────────────────────────────────────
export const TransactionItemSchema = z.object({
  sku:          z.string().max(100).optional(),
  description:  z.string().max(500).optional(),
  qty:          z.number().positive().optional(),
  unit_price:    z.number().nonnegative().optional(),
  item_discount: z.number().nonnegative().optional(),
  total_price:   z.number().nonnegative().optional(),
  tax_amount:    z.number().nonnegative().optional(),
  gross_amount:  z.number().nonnegative().optional(),
  net_amount:    z.number().nonnegative().optional(),
  dcs:           z.array(DcsItemSchema).optional(),
});
export type TransactionItemDto = z.infer<typeof TransactionItemSchema>;

// ── Webhook: Inbound Transaction ──────────────────────────────────────────────
export const WebhookTransactionSchema = z.object({
  transaction_id:   z.string().min(1).optional(),
  /** sale (default) | return — Retail Pro must send "return" for refunds/exchanges */
  transaction_type: z.enum(['sale', 'return']).default('sale'),
  /**
   * Original sale's Retail Pro transaction_id / document SID.
   * Required for accurate pro-rata points reverse on returns.
   */
  original_transaction_id: z.string().min(1).optional(),
  cust_sid:         z.string().max(100).optional(),
  customer_mobile:  phoneNumberSchema,               // only required field
  customer_name:    z.string().max(255).default(''),
  /** For returns: positive amount of merchandise being returned */
  sale_amount:      z.number().nonnegative().default(0),
  tax_amount:       z.number().nonnegative().optional(),
  gross_amount:     z.number().nonnegative().optional(),
  net_amount:       z.number().nonnegative().optional(),
  total_discount:   z.number().nonnegative().optional(),
  transaction_date: z.string().datetime({ offset: true }).optional(),
  store:            z.string().max(100).default(''),
  region:           z.string().max(100).default(''),
  receipt_no:       z.string().max(100).optional(),
  outlet:           z.string().max(100).optional(),
  country_code:     z.string().max(5).default('92'),
  redeem_points:        z.number().int().nonnegative().default(0),
  /** Returned line items (qty/amounts of what is being returned) */
  items:                z.array(TransactionItemSchema).optional(),
  test_expiry_minutes:  z.number().int().positive().optional(),
  text:                 z.string().optional(),
});
export type WebhookTransactionDto = z.infer<typeof WebhookTransactionSchema>;

// ── Webhook: Inbound Customer ─────────────────────────────────────────────────
export const WebhookCustomerSchema = z.object({
  customer_id: z.string().min(1),
  name: z.string().min(1).max(255),
  mobile: phoneNumberSchema,
  email: optionalEmailSchema,
  dob: z.string().optional().transform((v) => v === '' ? undefined : v),
  gender: z.string().optional().transform((v) => v === '' ? undefined : v)
    .pipe(z.enum(['Male', 'Female', 'Other']).optional()),
  region: z.string().optional().transform((v) => v === '' ? undefined : v),
  store:            z.string().max(100).optional().transform((v) => v === '' ? undefined : v),
  country_code:     z.string().max(5).default('92'),
  preferred_name:   z.string().max(100).optional().transform((v) => v === '' ? undefined : v),
  nationality:      z.string().max(100).optional().transform((v) => v === '' ? undefined : v),
  city:             z.string().max(100).optional().transform((v) => v === '' ? undefined : v),
  home_address:     z.string().optional().transform((v) => v === '' ? undefined : v),
  marital_status:   z.string().optional().transform((v) => v === '' ? undefined : v)
    .pipe(z.enum(['Single', 'Married', 'Divorced', 'Widowed']).optional()),
  delivery_address: z.string().optional().transform((v) => v === '' ? undefined : v),
  alternate_phone:  z.string().max(20).optional().transform((v) => v === '' ? undefined : v),
  occupation:       z.string().max(100).optional().transform((v) => v === '' ? undefined : v),
});
export type WebhookCustomerDto = z.infer<typeof WebhookCustomerSchema>;

export const CustomerUpdateSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  email: optionalEmailSchema,
  dateOfBirth: z.string().optional(),
  gender: z.enum(['Male', 'Female', 'Other']).optional(),
  region: z.string().max(100).optional(),
  store: z.string().max(100).optional(),
  isActive: z.boolean().optional(),
  status: z.enum(['active', 'inactive', 'blocked']).optional(),
  occupation: z.string().max(100).optional().nullable(),
  preferredChannel: z.enum(['WhatsApp', 'SMS', 'Email']).optional().nullable(),
  maritalStatus: z.enum(['Single', 'Married', 'Divorced', 'Widowed']).optional().nullable(),
  legalName: z.string().max(255).optional().nullable(),
  preferredName: z.string().max(100).optional().nullable(),
  nationality: z.string().max(100).optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  area: z.string().max(100).optional().nullable(),
  homeAddress: z.string().optional().nullable(),
  deliveryAddress: z.string().optional().nullable(),
  alternatePhone: z.string().max(20).optional().nullable(),
});
export type CustomerUpdateDto = z.infer<typeof CustomerUpdateSchema>;

// ── Loyalty Tier ──────────────────────────────────────────────────────────────
export const LoyaltyTierSchema = z.object({
  name: z.string().min(1).max(50),
  points_from: z.number().int().nonnegative(),
  points_to: z.number().int().positive().nullable(),
  spend_from: z.number().nonnegative(),
  spend_to: z.number().positive().nullable(),
  reward_percentage: z.number().positive().max(100),
  benefits: z.record(z.unknown()).optional(),
});
export type LoyaltyTierDto = z.infer<typeof LoyaltyTierSchema>;

// ── WhatsApp Config ───────────────────────────────────────────────────────────
export const WhatsAppConfigSchema = z.object({
  access_token: z.string().min(1),
  phone_number_id: z.string().min(1),
  business_account_id: z.string().min(1),
  template_expiry: z.string().min(1),
  template_birthday: z.string().min(1),
  template_points_earned: z.string().min(1),
  template_tier_upgrade: z.string().min(1),
  is_active: z.boolean().default(true),
});
export type WhatsAppConfigDto = z.infer<typeof WhatsAppConfigSchema>;

// ── Report Filters ────────────────────────────────────────────────────────────
export const ReportFilterSchema = z.object({
  region: z.string().optional(),
  store: z.string().optional(),
  tier_id: z.coerce.number().int().optional(),
  gender: z.enum(['Male', 'Female', 'Other']).optional(),
  age_from: z.coerce.number().int().optional(),
  age_to: z.coerce.number().int().optional(),
  date_from: z.string().optional(),
  date_to: z.string().optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  year: z.coerce.number().int().min(2000).optional(),
  limit: z.coerce.number().int().positive().default(100),
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().positive().max(500).default(50),
});
export type ReportFilterDto = z.infer<typeof ReportFilterSchema>;

// ── Redemption ────────────────────────────────────────────────────────────────
export const RedeemPointsSchema = z.object({
  points_to_redeem: z.number().int().positive(),
  transaction_id: z.string().min(1),
  store: z.string().min(1),
  region: z.string().min(1),
});
export type RedeemPointsDto = z.infer<typeof RedeemPointsSchema>;

// ── WhatsApp Test ─────────────────────────────────────────────────────────────
export const WhatsAppTestSchema = z.object({
  to: phoneNumberSchema,
  template_name: z.string().min(1),
  message: z.string().min(1).optional(),
});
export type WhatsAppTestDto = z.infer<typeof WhatsAppTestSchema>;
