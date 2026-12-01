/** WAHA (WhatsApp HTTP API) helpers for Loyalty Plus */

export const WAHA_DEFAULT_SESSION = 'Taar_Consulting';

const PRODUCTION_WEB_BASE = 'https://loyaltyplus.myomniconnect.net';
const AKMAL_DEV_WEB_BASE = 'https://frontend-akmal-dev.up.railway.app';

/**
 * Frontend base URL for survey / deep links in WhatsApp.
 * Prefer explicit env; otherwise map AKMAL-DEV Railway API → frontend-akmal-dev
 * so we never accidentally send production survey links from the AKMAL branch.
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

  if (/akmal[-_]?dev|backend-akmal-dev/i.test(railwayHints)) {
    return AKMAL_DEV_WEB_BASE;
  }

  const corsOrigins = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\//i.test(s));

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

function looksLikeTextTemplate(value?: string | null): boolean {
  if (!value) return false;
  return /\{\{?\w+\}?\}/.test(value) || value.includes(' ') || value.length > 40;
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

  const candidate = opts.configuredTemplate || opts.templateName;
  if (looksLikeTextTemplate(candidate)) {
    return interpolateTemplate(candidate!, vars).trim();
  }

  const type = (opts.notificationType ?? '').toLowerCase();

  if (type === 'otp' || (type.includes('otp') && !type.includes('redemption'))) {
    return `Your Loyalty Plus OTP is ${vars.code || 'N/A'}. It expires shortly. Do not share this code.`;
  }
  if (type === 'redemption_otp' || type.includes('redemption')) {
    return `Your Loyalty Plus redemption OTP is ${vars.code || 'N/A'}. Do not share this code.`;
  }
  if (type === 'registration') {
    return `Hi ${name}! Welcome to Loyalty Plus. We're glad to have you with us.`;
  }
  if (type === 'points_earned') {
    const earned = vars.points_earned || vars.points || '0';
    const balance = vars.total_points || vars.remaing_balance || vars.remaining_balance || 'N/A';
    const tier = vars.tier ? ` Tier: ${vars.tier}.` : '';
    return `Hi ${name}! You earned ${earned} Loyalty Plus points. Your new balance is ${balance}.${tier}`;
  }
  if (type === 'transaction') {
    const amount = vars.sms_invoice || 'N/A';
    const receipt = vars.sms_no || 'N/A';
    const earned = vars.points_earned || vars.points || '';
    const redeemed = vars.points_redeemed || '';
    const balance = vars.remaing_balance || vars.remaining_balance || vars.total_points || 'N/A';
    const survey = vars.survey_url ? `\nShare feedback: ${vars.survey_url}` : '';
    const earnedLine = earned && earned !== '0' ? ` You earned ${earned} points.` : '';
    const redeemedLine = redeemed && redeemed !== '0' ? ` You redeemed ${redeemed} points.` : '';
    return `Hi ${name}! Thanks for your purchase of ${amount}. Receipt: ${receipt}.${earnedLine}${redeemedLine} Points balance: ${balance}.${survey}`;
  }
  if (type === 'birthday') {
    return `Happy Birthday ${name}! Enjoy a special offer from Loyalty Plus.`;
  }
  if (type.startsWith('expiry_warning') || type === 'points_expiry') {
    const points = vars.points || 'some';
    const days = vars.days_ahead || vars.days || '';
    const date = vars.expiry_date || '';
    const when = days ? ` in ${days} day(s)` : '';
    const on = date ? ` on ${date}` : '';
    return `Hi ${name}, ${points} of your Loyalty Plus points expire${when}${on}. Redeem them soon!`;
  }
  if (type === 'points_expired') {
    return `Hi ${name}, some of your Loyalty Plus points have expired. Keep shopping to earn more rewards.`;
  }
  if (type === 'tier_upgrade') {
    return `Congratulations ${name}! You've been upgraded. Keep earning rewards with Loyalty Plus.`;
  }
  if (type === 'test' || type === 'manual') {
    return `Hi ${name}, this is a test message from Loyalty Plus.`;
  }

  return `Hi ${name}, you have a new notification from Loyalty Plus.`;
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
