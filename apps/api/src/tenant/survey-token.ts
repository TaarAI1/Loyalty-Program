import { createHmac, timingSafeEqual } from 'crypto';

function secret() {
  return process.env['JWT_SECRET'] ?? 'loyalty-jwt-secret-change-in-prod';
}

export function signSurveyToken(tenantId: string, retailproId: string, transactionId: string): string {
  return createHmac('sha256', secret())
    .update(`${tenantId}:${retailproId}:${transactionId}`)
    .digest('hex');
}

export function verifySurveySignature(
  tenantId: string,
  retailproId: string,
  transactionId: string,
  sig: string,
): boolean {
  const expected = signSurveyToken(tenantId, retailproId, transactionId);
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function buildSurveyUrl(
  webBaseUrl: string,
  tenantId: string,
  retailproId: string,
  transactionId: string,
): string {
  const sig = signSurveyToken(tenantId, retailproId, transactionId);
  const params = new URLSearchParams({
    retailpro_id: retailproId,
    transaction_id: transactionId,
    tenant_id: tenantId,
    sig,
  });
  return `${webBaseUrl.replace(/\/$/, '')}/survey?${params.toString()}`;
}
