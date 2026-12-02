import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateReturnPointsAllocation } from './utils';
import { buildWahaText } from './waha';

describe('calculateReturnPointsAllocation', () => {
  it('full return reverses all earned and restores all redeemed', () => {
    const r = calculateReturnPointsAllocation({
      originalSaleAmount: 100000,
      originalPointsEarned: 10000,
      originalPointsRedeemed: 5000,
      alreadyReversedEarned: 0,
      alreadyRestoredRedeemed: 0,
      returnAmount: 100000,
    });
    assert.equal(r.ratio, 1);
    assert.equal(r.pointsToReverse, 10000);
    assert.equal(r.pointsToRestore, 5000);
  });

  it('partial return 2 of 10 equal items → 20%', () => {
    const r = calculateReturnPointsAllocation({
      originalSaleAmount: 100000,
      originalPointsEarned: 10000,
      originalPointsRedeemed: 0,
      alreadyReversedEarned: 0,
      alreadyRestoredRedeemed: 0,
      returnAmount: 20000,
    });
    assert.equal(r.ratio, 0.2);
    assert.equal(r.pointsToReverse, 2000);
    assert.equal(r.pointsToRestore, 0);
  });

  it('second partial return is capped by remaining reversible points', () => {
    const r = calculateReturnPointsAllocation({
      originalSaleAmount: 100000,
      originalPointsEarned: 10000,
      originalPointsRedeemed: 0,
      alreadyReversedEarned: 8000,
      alreadyRestoredRedeemed: 0,
      returnAmount: 50000, // would be 5000, but only 2000 left
    });
    assert.equal(r.pointsToReverse, 2000);
  });

  it('return amount above original is capped at 100%', () => {
    const r = calculateReturnPointsAllocation({
      originalSaleAmount: 10000,
      originalPointsEarned: 1000,
      originalPointsRedeemed: 0,
      alreadyReversedEarned: 0,
      alreadyRestoredRedeemed: 0,
      returnAmount: 99999,
    });
    assert.equal(r.ratio, 1);
    assert.equal(r.pointsToReverse, 1000);
  });
});

describe('return WhatsApp text', () => {
  it('mentions reversed points for Akmal', () => {
    const text = buildWahaText({
      notificationType: 'return',
      customerName: 'Akmal',
      vars: {
        return_amount: '20000',
        points_reversed: '2000',
        points_restored: '0',
        remaing_balance: '8000',
      },
    });
    assert.match(text, /Hi Akmal!/);
    assert.match(text, /2000 points were reversed/);
    assert.match(text, /Available points: 8000/);
  });
});
