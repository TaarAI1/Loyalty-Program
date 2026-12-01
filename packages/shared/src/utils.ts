/**
 * Formats a phone number by normalising country code prefix.
 * Strips non-digits, removes leading zero, prepends countryCode if absent.
 */
export function formatPhoneNumber(number: string, countryCode = '92'): string {
  let cleaned = number.replace(/[^0-9]/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = cleaned.substring(1);
  }
  if (cleaned.startsWith(countryCode)) {
    return cleaned;
  }
  return countryCode + cleaned;
}

/**
 * Calculates points earned for a sale amount at a given reward percentage.
 * Standard loyalty practice: round to nearest integer.
 */
export function calculatePoints(saleAmount: number, rewardPercentage: number): number {
  return Math.round((saleAmount * rewardPercentage) / 100);
}

/**
 * Pro-rata points reverse / redeem-restore for a return (full or partial).
 * Caps so cumulative reverses never exceed what was earned/redeemed on the original sale.
 */
export function calculateReturnPointsAllocation(opts: {
  originalSaleAmount: number;
  originalPointsEarned: number;
  originalPointsRedeemed: number;
  alreadyReversedEarned: number;
  alreadyRestoredRedeemed: number;
  returnAmount: number;
}): {
  ratio: number;
  pointsToReverse: number;
  pointsToRestore: number;
} {
  const originalSale = Math.max(0, Number(opts.originalSaleAmount) || 0);
  const returnAmt = Math.max(0, Number(opts.returnAmount) || 0);
  const earned = Math.max(0, Math.trunc(opts.originalPointsEarned) || 0);
  const redeemed = Math.max(0, Math.trunc(opts.originalPointsRedeemed) || 0);
  const alreadyRev = Math.max(0, Math.trunc(opts.alreadyReversedEarned) || 0);
  const alreadyRes = Math.max(0, Math.trunc(opts.alreadyRestoredRedeemed) || 0);

  const remainingEarn = Math.max(0, earned - alreadyRev);
  const remainingRedeem = Math.max(0, redeemed - alreadyRes);

  if (originalSale <= 0 || returnAmt <= 0) {
    return { ratio: 0, pointsToReverse: 0, pointsToRestore: 0 };
  }

  const ratio = Math.min(1, returnAmt / originalSale);
  const pointsToReverse = Math.min(remainingEarn, Math.round(earned * ratio));
  const pointsToRestore = Math.min(remainingRedeem, Math.round(redeemed * ratio));

  return { ratio, pointsToReverse, pointsToRestore };
}

/**
 * Returns a date 365 days from the given date (rolling expiry policy).
 */
export function getExpiryDate(earningDate: Date): Date {
  const expiry = new Date(earningDate);
  expiry.setDate(expiry.getDate() + 365);
  return expiry;
}

/**
 * Generates a birthday discount code.
 */
export function generateBirthdayCode(customerId: string, date: Date): string {
  const yyyymmdd = date.toISOString().slice(0, 10).replace(/-/g, '');
  return `BDAY30-${customerId.slice(0, 8).toUpperCase()}-${yyyymmdd}`;
}
