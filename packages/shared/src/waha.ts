/** WAHA (WhatsApp HTTP API) helpers for Loyalty Plus */

export const WAHA_DEFAULT_SESSION = 'Taar_Consulting';

const PRODUCTION_WEB_BASE = 'https://loyaltyplus.myomniconnect.net';
const AKMAL_DEV_WEB_BASE = 'https://frontend-akmal-dev.up.railway.app';
/** Survey host for the new-theme stack (API: backend-new-theme.up.railway.app) */
const NEW_THEME_WEB_BASE = 'https://frontend-new-theme.up.railway.app';

/**
 * Frontend base URL for survey / deep links in WhatsApp.
 * Prefer explicit env; otherwise map Railway API env → matching frontend
 * so we never accidentally send production survey links from a non-prod API.
 */
export function resolveWebBaseUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const strip = (u: string) => u.trim().replace(/\/+$/, '');
  const explicit = (env.WEB_BASE_URL || env.FRONTEND_URL || '').trim();
  if (explicit) return strip(explicit);

  const railwayHints = [
    env.RAILWAY_PUBLIC_DOMAIN,
    env.RAILWAY_STATIC_URL,
    env.RAILWAY_SERVICE_NAME,
    env.RAILWAY_ENVIRONMENT_NAME,
    env.RAILWAY_PROJECT_NAME,
  ]
    .filter(Boolean)
    .join(' ');

  if (/new[-_]?theme|backend-new-theme/i.test(railwayHints)) {
    return NEW_THEME_WEB_BASE;
  }

  if (/akmal[-_]?dev|backend-akmal-dev/i.test(railwayHints)) {
    return AKMAL_DEV_WEB_BASE;
  }

  const corsOrigins = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\//i.test(s));

  const newThemeCors = corsOrigins.find((o) => /frontend-new-theme|new-theme/i.test(o));
  if (newThemeCors) return strip(newThemeCors);

  const akmalCors = corsOrigins.find((o) => /frontend-akmal-dev|akmal-dev/i.test(o));
  if (akmalCors) return strip(akmalCors);

  const nonProdCors = corsOrigins.find(
    (o) => !/loyaltyplus\.myomniconnect\.net/i.test(o),
  );
  if (nonProdCors) return strip(nonProdCors);

  if (corsOrigins[0]) return strip(corsOrigins[0]);

  return PRODUCTION_WEB_BASE;
}

export function isWahaProvider(apiProvider?: string | null): boolean {
  return (apiProvider ?? '').toLowerCase() === 'waha';
}

/** Digits-only phone (with country code) → WAHA chatId */
export function toWahaChatId(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, '');
  return `${digits}@c.us`;
}

/**
 * Resolve WAHA sendText URL from stored apiUrl.
 * Accepts base URL or a full .../api/sendText URL.
 */
export function resolveWahaSendTextUrl(apiUrl: string): string {
  const trimmed = apiUrl.trim().replace(/\/+$/, '');
  if (/\/api\/sendText$/i.test(trimmed)) return trimmed;
  if (/\/api$/i.test(trimmed)) return `${trimmed}/sendText`;
  return `${trimmed}/api/sendText`;
}

export function interpolateTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}|\{([\w.]+)\}/g, (_, a, b) => {
    const key = (a || b) as string;
    return vars[key] ?? '';
  });
}

/** True only for real message bodies — not WATI/Meta template slugs. */
export function looksLikeTextTemplate(value?: string | null): boolean {
  if (!value) return false;
  const v = value.trim();
  if (!v) return false;
  // snake_case / kebab slug e.g. points_earned_confirmation — never treat as body
  if (/^[a-z0-9]+(?:[_-][a-z0-9]+)+$/i.test(v)) return false;
  if (/\{\{?\s*[\w.]+\s*\}?\}/.test(v)) return true;
  if (v.includes(' ') || v.includes('\n')) return true;
  return false;
}

export type WahaMessageKind =
  | 'otp'
  | 'redemption_otp'
  | 'registration'
  | 'points_earned'
  | 'transaction'
  | 'return'
  | 'birthday'
  | 'points_expiry'
  | 'points_expired'
  | 'tier_upgrade'
  | 'test'
  | 'manual'
  | 'resend'
  | 'unknown';

/** Map notificationType to a canonical kind — exact matches only (no loose includes). */
export function resolveWahaMessageKind(notificationType?: string | null): WahaMessageKind {
  const t = (notificationType ?? '').toLowerCase().trim();
  if (!t) return 'unknown';
  if (t === 'redemption_otp' || t === 'otp_redemption' || t === 'points_redemption_otp') {
    return 'redemption_otp';
  }
  if (t === 'otp' || t === 'otp_verification' || t === 'verification_otp') return 'otp';
  if (t === 'registration' || t === 'welcome' || t === 'new_customer') return 'registration';
  if (t === 'points_earned') return 'points_earned';
  if (t === 'transaction') return 'transaction';
  if (t === 'return' || t === 'refund' || t === 'points_reversed') return 'return';
  if (t === 'birthday') return 'birthday';
  if (t === 'points_expired') return 'points_expired';
  if (t === 'points_expiry' || t.startsWith('expiry_warning')) return 'points_expiry';
  if (t === 'tier_upgrade') return 'tier_upgrade';
  if (t === 'test') return 'test';
  if (t === 'manual') return 'manual';
  if (t === 'resend') return 'resend';
  return 'unknown';
}

/** Reject cross-contaminated config text (e.g. redemption OTP body on registration). */
export function isTemplateCompatibleWithKind(kind: WahaMessageKind, body: string): boolean {
  const lower = body.toLowerCase();
  const looksLikeOtp =
    /\b(otp|verification code|one[-\s]?time)\b/.test(lower) &&
    !/\b(earn|purchase|welcome|birthday|expire|upgraded|feedback)\b/.test(lower);
  const looksLikeRedemptionOtp = /\bredemption\s+otp\b|\bpoints\s+redemption\s+otp\b/.test(lower);

  if (kind === 'registration' || kind === 'transaction' || kind === 'return' || kind === 'tier_upgrade' || kind === 'birthday' || kind === 'points_earned' || kind === 'points_expiry' || kind === 'points_expired') {
    if (looksLikeRedemptionOtp || looksLikeOtp) return false;
  }
  if (kind === 'otp' && looksLikeRedemptionOtp) return false;
  if (kind === 'redemption_otp' && /\bwelcome to loyalty\b/.test(lower)) return false;
  return true;
}

function defaultWahaText(kind: WahaMessageKind, name: string, vars: Record<string, string>): string {
  switch (kind) {
    case 'otp':
      return `Your Loyalty Plus OTP is ${vars.code || 'N/A'}. It expires shortly. Do not share this code.`;
    case 'redemption_otp':
      return `Your Loyalty Plus redemption OTP is ${vars.code || 'N/A'}. Do not share this code.`;
    case 'registration':
      return `Hi ${name}! Welcome to Loyalty Plus. We're glad to have you with us.`;
    case 'points_earned': {
      const earned = vars.points_earned || vars.points || '0';
      const balance = vars.total_points || vars.remaing_balance || vars.remaining_balance || 'N/A';
      const tier = vars.tier ? ` Tier: ${vars.tier}.` : '';
      return `Hi ${name}! You earned ${earned} Loyalty Plus points. Your new balance is ${balance}.${tier}`;
    }
    case 'transaction': {
      const amount = vars.sms_invoice || 'N/A';
      const receipt = vars.sms_no || 'N/A';
      const earned = vars.points_earned || vars.points || '';
      const redeemed = vars.points_redeemed || '';
      const balance = vars.remaing_balance || vars.remaining_balance || vars.total_points || 'N/A';
      const survey = vars.survey_url ? `\nShare feedback: ${vars.survey_url}` : '';
      const earnedLine = earned && earned !== '0' ? ` You earned ${earned} points.` : '';
      const redeemedLine = redeemed && redeemed !== '0' ? ` You redeemed ${redeemed} points.` : '';
      return `Hi ${name}! Thanks for your purchase of ${amount}. Receipt: ${receipt}.${earnedLine}${redeemedLine} Available points: ${balance}.${survey}`;
    }
    case 'return': {
      const reversed = vars.points_reversed || vars.points || '0';
      const restored = vars.points_restored || '';
      const balance = vars.remaing_balance || vars.remaining_balance || vars.total_points || 'N/A';
      const amount = vars.sms_invoice || vars.return_amount || '';
      const amountLine = amount ? ` Return amount: ${amount}.` : '';
      const restoredLine =
        restored && restored !== '0' ? ` ${restored} redeemed points were restored.` : '';
      return `Hi ${name}! Your return was processed.${amountLine} ${reversed} points were reversed.${restoredLine} Available points: ${balance}.`;
    }
    case 'birthday':
      return `Happy Birthday ${name}! Enjoy a special offer from Loyalty Plus.`;
    case 'points_expiry': {
      const points = vars.points || 'some';
      const days = vars.days_ahead || vars.days || '';
      const date = vars.expiry_date || '';
      const when = days ? ` in ${days} day(s)` : '';
      const on = date ? ` on ${date}` : '';
      return `Hi ${name}, ${points} of your Loyalty Plus points expire${when}${on}. Redeem them soon!`;
    }
    case 'points_expired':
      return `Hi ${name}, some of your Loyalty Plus points have expired. Keep shopping to earn more rewards.`;
    case 'tier_upgrade':
      return `Congratulations ${name}! You've been upgraded. Keep earning rewards with Loyalty Plus.`;
    case 'test':
    case 'manual':
      return `Hi ${name}, this is a test message from Loyalty Plus.`;
    case 'resend':
    case 'unknown':
    default:
      return `Hi ${name}, you have a new notification from Loyalty Plus.`;
  }
}

export function buildWahaText(opts: {
  notificationType?: string;
  templateName?: string;
  configuredTemplate?: string | null;
  customerName?: string;
  vars?: Record<string, string>;
}): string {
  const name = opts.customerName?.trim() || 'Customer';
  const raw = opts.vars ?? {};
  const vars: Record<string, string> = {
    ...raw,
    customer_name: name,
    name,
    code: raw.code || raw.body_1 || '',
    body_1: raw.body_1 || raw.code || '',
  };

  const kind = resolveWahaMessageKind(opts.notificationType);

  // Prefer explicit custom body only when it is a real message and matches this kind.
  // Never fall back to WATI template slugs (templateName) as message text.
  const candidate = opts.configuredTemplate?.trim() || '';
  if (
    looksLikeTextTemplate(candidate) &&
    isTemplateCompatibleWithKind(kind, candidate)
  ) {
    return interpolateTemplate(candidate, vars).trim();
  }

  return defaultWahaText(kind, name, vars);
}

export function buildWahaReceiptText(data: {
  customerName?: string;
  storeName?: string;
  transactionNo?: string;
  date?: string;
  items: { name: string; qty: number; unitPrice: number; total: number }[];
  subtotal: number;
  discount?: number;
  tax: number;
  gross: number;
}): string {
  const name = data.customerName?.trim() || 'Valued Customer';
  const store = data.storeName?.trim() || 'our store';
  const lines = [
    `Hi ${name}, thank you for shopping at ${store}!`,
    data.transactionNo ? `Transaction: ${data.transactionNo}` : null,
    data.date ? `Date: ${data.date}` : null,
    '',
    'Items:',
    ...data.items.map(
      (i) => `• ${i.name} x${i.qty} @ ${i.unitPrice.toFixed(2)} = ${i.total.toFixed(2)}`,
    ),
    '',
    `Subtotal: ${data.subtotal.toFixed(2)}`,
    data.discount ? `Discount: ${data.discount.toFixed(2)}` : null,
    `Tax: ${data.tax.toFixed(2)}`,
    `Total: ${data.gross.toFixed(2)}`,
    '',
    'We appreciate your business!',
  ];
  return lines.filter((l) => l !== null).join('\n');
}
