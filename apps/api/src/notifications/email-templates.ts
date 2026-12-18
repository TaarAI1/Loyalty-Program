/**
 * Branded HTML email templates for Loyalty Plus (navy #000820 / lime #B9EB32).
 * Pure functions — no Nest / DB dependencies — so they are easy to preview and test.
 */

export type EmailKind =
  | 'registration'
  | 'otp'
  | 'redemption_otp'
  | 'transaction'
  | 'tier_upgrade';

export interface RenderedEmail {
  subject: string;
  html: string;
}

const NAVY = '#000820';
const LIME = '#B9EB32';
const LIME_WASH = '#F4FCE3';
const SKY = '#88C8FF';

export function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderShell(opts: {
  brand: string;
  title: string;
  subtitle?: string;
  bodyHtml: string;
  footerNote?: string;
}): string {
  const brand = escapeHtml(opts.brand);
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
        <tr><td style="background:${NAVY};padding:26px 32px;text-align:center;">
          <div style="font-size:12px;color:${LIME};letter-spacing:3px;text-transform:uppercase;font-weight:bold;">${brand}</div>
          <h1 style="margin:10px 0 0;color:#ffffff;font-size:22px;line-height:1.3;">${escapeHtml(opts.title)}</h1>
          ${opts.subtitle ? `<div style="margin-top:6px;color:${SKY};font-size:14px;">${escapeHtml(opts.subtitle)}</div>` : ''}
        </td></tr>
        <tr><td style="height:4px;background:${LIME};font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td style="padding:32px;color:#111827;">${opts.bodyHtml}</td></tr>
        <tr><td style="background:#f9fafb;padding:18px 32px;text-align:center;font-size:12px;color:#6b7280;line-height:1.6;">
          ${escapeHtml(opts.footerNote ?? `Sent by ${opts.brand}. If you did not expect this email, you can safely ignore it.`)}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

function greeting(name: string): string {
  return `<p style="margin:0 0 16px;font-size:15px;color:#111827;">Hi ${escapeHtml(name || 'Customer')},</p>`;
}

function paragraph(text: string): string {
  return `<p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.7;">${text}</p>`;
}

function detailRow(label: string, value: string, strong = false): string {
  return `<tr>
  <td style="padding:10px 14px;border:1px solid #e5e7eb;background:#f9fafb;font-weight:600;width:45%;font-size:13px;color:#374151;">${escapeHtml(label)}</td>
  <td style="padding:10px 14px;border:1px solid #e5e7eb;font-size:13px;color:${strong ? '#3F5A10' : '#111827'};${strong ? 'font-weight:bold;' : ''}">${escapeHtml(value)}</td>
</tr>`;
}

function detailTable(rows: string[]): string {
  const body = rows.filter(Boolean).join('');
  if (!body) return '';
  return `<table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px;">${body}</table>`;
}

function button(label: string, href: string): string {
  return `<p style="margin:24px 0 0;text-align:center;">
  <a href="${escapeHtml(href)}" style="display:inline-block;background:${LIME};color:${NAVY};font-weight:bold;font-size:14px;text-decoration:none;padding:13px 28px;border-radius:10px;">${escapeHtml(label)}</a>
</p>`;
}

function otpBlock(code: string, minutes: number): string {
  return `<div style="text-align:center;margin:8px 0 22px;">
  <div style="display:inline-block;background:${LIME_WASH};border:2px dashed ${LIME};border-radius:14px;padding:18px 36px;">
    <span style="font-family:'Courier New',Courier,monospace;font-size:36px;letter-spacing:10px;font-weight:bold;color:${NAVY};">${escapeHtml(code)}</span>
  </div>
  <p style="margin:12px 0 0;font-size:13px;color:#6b7280;">This code expires in <strong>${minutes} minutes</strong>.</p>
</div>
<p style="margin:0;padding:12px 14px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:12px;color:#b91c1c;line-height:1.6;">
  Never share this code with anyone — Loyalty Plus staff will never ask for it.
</p>`;
}

// ── Templates ────────────────────────────────────────────────────────────────

export function renderRegistrationEmail(opts: { customerName: string; brand?: string }): RenderedEmail {
  const brand = opts.brand || 'Loyalty Plus';
  return {
    subject: `Welcome to ${brand}`,
    html: renderShell({
      brand,
      title: 'Welcome aboard',
      subtitle: 'Your loyalty membership is active',
      bodyHtml:
        greeting(opts.customerName) +
        paragraph(`Welcome to <strong>${escapeHtml(brand)}</strong>! We're glad to have you with us.`) +
        detailTable([
          detailRow('Earn', 'Points on every purchase', true),
          detailRow('Redeem', 'Use points as discounts at checkout'),
          detailRow('Grow', 'Move up tiers for better rewards'),
        ]) +
        paragraph('Show your registered phone number at the till and your points are added automatically.'),
    }),
  };
}

export function renderOtpEmail(opts: {
  customerName: string;
  code: string;
  minutes?: number;
  brand?: string;
}): RenderedEmail {
  const brand = opts.brand || 'Loyalty Plus';
  return {
    subject: `Your ${brand} verification code`,
    html: renderShell({
      brand,
      title: 'Verify your account',
      subtitle: 'One-time password',
      bodyHtml:
        greeting(opts.customerName) +
        paragraph('Use the code below to complete your registration.') +
        otpBlock(opts.code, opts.minutes ?? 5),
    }),
  };
}

export function renderRedemptionOtpEmail(opts: {
  customerName: string;
  code: string;
  minutes?: number;
  points?: string;
  brand?: string;
}): RenderedEmail {
  const brand = opts.brand || 'Loyalty Plus';
  return {
    subject: `Your ${brand} redemption code`,
    html: renderShell({
      brand,
      title: 'Confirm points redemption',
      subtitle: 'One-time password',
      bodyHtml:
        greeting(opts.customerName) +
        paragraph('Use the code below to confirm redeeming your loyalty points.') +
        (opts.points ? detailTable([detailRow('Points to redeem', opts.points, true)]) : '') +
        otpBlock(opts.code, opts.minutes ?? 10),
    }),
  };
}

export function renderTransactionEmail(opts: {
  customerName: string;
  vars: Record<string, string>;
  brand?: string;
}): RenderedEmail {
  const brand = opts.brand || 'Loyalty Plus';
  const v = opts.vars;
  const redeemed = v['points_redeemed'] && v['points_redeemed'] !== '0' ? v['points_redeemed'] : '';
  const amount = (v['sms_invoice'] ?? '').trim();
  const tax = (v['tax_amount'] ?? '').trim();
  const discount = (v['discount_amount'] ?? '').trim();
  const hasTax = tax && tax !== '0' && tax !== '0.00';
  const hasDiscount = discount && discount !== '0' && discount !== '0.00';
  const earned = v['points_earned'] ?? '0';
  const subjectAmount = amount && amount !== '0' && amount !== '0.00' ? ` · ${amount}` : '';
  return {
    subject: `Purchase update${subjectAmount} — ${brand}`,
    html: renderShell({
      brand,
      title: 'Thank you for your purchase',
      subtitle: 'Your points have been updated',
      bodyHtml:
        greeting(opts.customerName) +
        paragraph('Here is a summary of your visit.') +
        detailTable([
          v['sms_no'] ? detailRow('Receipt', v['sms_no']) : '',
          detailRow('Amount', amount || '0.00', true),
          hasTax ? detailRow('Tax', tax) : '',
          hasDiscount ? detailRow('Discount', discount) : '',
          detailRow('Points earned', earned, true),
          redeemed ? detailRow('Points redeemed', redeemed) : '',
          detailRow('Available points', v['total_points'] ?? v['remaing_balance'] ?? '0'),
          v['tier'] ? detailRow('Tier', v['tier']) : '',
        ]) +
        (v['survey_url'] ? button('Share your feedback', v['survey_url']) : ''),
    }),
  };
}

export function renderTierUpgradeEmail(opts: {
  customerName: string;
  tier: string;
  brand?: string;
}): RenderedEmail {
  const brand = opts.brand || 'Loyalty Plus';
  return {
    subject: `Congratulations — you're now ${opts.tier}`,
    html: renderShell({
      brand,
      title: 'You moved up a tier',
      subtitle: `Welcome to ${opts.tier}`,
      bodyHtml:
        greeting(opts.customerName) +
        paragraph(`Congratulations! You have reached the <strong>${escapeHtml(opts.tier)}</strong> tier.`) +
        detailTable([detailRow('New tier', opts.tier, true)]) +
        paragraph('Keep shopping to unlock even more rewards.'),
    }),
  };
}

export function renderEmail(
  kind: EmailKind,
  opts: {
    customerName: string;
    brand?: string;
    code?: string;
    minutes?: number;
    points?: string;
    tier?: string;
    vars?: Record<string, string>;
  },
): RenderedEmail {
  switch (kind) {
    case 'registration':
      return renderRegistrationEmail({ customerName: opts.customerName, brand: opts.brand });
    case 'otp':
      return renderOtpEmail({
        customerName: opts.customerName,
        code: opts.code ?? '',
        minutes: opts.minutes,
        brand: opts.brand,
      });
    case 'redemption_otp':
      return renderRedemptionOtpEmail({
        customerName: opts.customerName,
        code: opts.code ?? '',
        minutes: opts.minutes,
        points: opts.points,
        brand: opts.brand,
      });
    case 'tier_upgrade':
      return renderTierUpgradeEmail({
        customerName: opts.customerName,
        tier: opts.tier ?? '',
        brand: opts.brand,
      });
    case 'transaction':
    default:
      return renderTransactionEmail({
        customerName: opts.customerName,
        vars: opts.vars ?? {},
        brand: opts.brand,
      });
  }
}
