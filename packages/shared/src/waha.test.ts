import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWahaText,
  looksLikeTextTemplate,
  resolveWahaMessageKind,
  isTemplateCompatibleWithKind,
} from './waha';

describe('looksLikeTextTemplate', () => {
  it('rejects WATI slugs even when long', () => {
    assert.equal(looksLikeTextTemplate('points_earned_confirmation'), false);
    assert.equal(looksLikeTextTemplate('loyalty_plus_points_redemption_otp_v2'), false);
  });

  it('accepts real message bodies', () => {
    assert.equal(looksLikeTextTemplate('Hi {{name}}! Welcome to Loyalty Plus.'), true);
    assert.equal(looksLikeTextTemplate('Your Loyalty Plus OTP is {{code}}.'), true);
  });
});

describe('resolveWahaMessageKind', () => {
  it('uses exact kinds only', () => {
    assert.equal(resolveWahaMessageKind('registration'), 'registration');
    assert.equal(resolveWahaMessageKind('otp'), 'otp');
    assert.equal(resolveWahaMessageKind('redemption_otp'), 'redemption_otp');
    assert.equal(resolveWahaMessageKind('transaction'), 'transaction');
    assert.equal(resolveWahaMessageKind('expiry_warning_7d'), 'points_expiry');
    // must NOT treat registration as redemption via loose includes
    assert.equal(resolveWahaMessageKind('registration'), 'registration');
  });
});

describe('buildWahaText message audit', () => {
  it('new customer / registration → welcome (not redemption OTP)', () => {
    const text = buildWahaText({
      notificationType: 'registration',
      customerName: 'Akmal',
      configuredTemplate: 'Your Loyalty Plus redemption OTP is {{code}}. Do not share this code.',
    });
    assert.match(text, /Hi Akmal! Welcome to Loyalty Plus/);
    assert.doesNotMatch(text, /redemption OTP/i);
  });

  it('registration ignores WATI slug template name', () => {
    const text = buildWahaText({
      notificationType: 'registration',
      customerName: 'Akmal',
      templateName: 'points_earned_confirmation',
      configuredTemplate: 'points_earned_confirmation',
    });
    assert.equal(text, `Hi Akmal! Welcome to Loyalty Plus. We're glad to have you with us.`);
  });

  it('otp → regular OTP, rejects redemption body in otp template', () => {
    const text = buildWahaText({
      notificationType: 'otp',
      customerName: 'Akmal',
      configuredTemplate: 'Your Loyalty Plus redemption OTP is {{code}}.',
      vars: { code: '123456' },
    });
    assert.equal(
      text,
      'Your Loyalty Plus OTP is 123456. It expires shortly. Do not share this code.',
    );
  });

  it('redemption_otp → redemption OTP only', () => {
    const text = buildWahaText({
      notificationType: 'redemption_otp',
      customerName: 'Akmal',
      vars: { code: '654321' },
    });
    assert.equal(text, 'Your Loyalty Plus redemption OTP is 654321. Do not share this code.');
  });

  it('transaction includes points earned for Akmal', () => {
    const text = buildWahaText({
      notificationType: 'transaction',
      customerName: 'Akmal',
      vars: {
        sms_invoice: '5000',
        sms_no: 'R-1',
        points_earned: '200',
        remaing_balance: '1200',
      },
    });
    assert.match(text, /Hi Akmal!/);
    assert.match(text, /You earned 200 points/);
    assert.match(text, /Available points: 1200/);
  });

  it('tier_upgrade / birthday / expiry defaults', () => {
    assert.match(
      buildWahaText({ notificationType: 'tier_upgrade', customerName: 'Akmal' }),
      /Congratulations Akmal!/,
    );
    assert.match(
      buildWahaText({ notificationType: 'birthday', customerName: 'Akmal' }),
      /Happy Birthday Akmal!/,
    );
    assert.match(
      buildWahaText({
        notificationType: 'expiry_warning_7d',
        customerName: 'Akmal',
        vars: { points: '150', days_ahead: '7' },
      }),
      /Hi Akmal, 150 of your Loyalty Plus points expire in 7 day\(s\)/,
    );
  });

  it('compatible custom registration body is kept', () => {
    const text = buildWahaText({
      notificationType: 'registration',
      customerName: 'Akmal',
      configuredTemplate: 'Welcome aboard {{name}} — thanks for joining Loyalty Plus!',
    });
    assert.equal(text, 'Welcome aboard Akmal — thanks for joining Loyalty Plus!');
  });
});

describe('isTemplateCompatibleWithKind', () => {
  it('blocks otp text on registration', () => {
    assert.equal(
      isTemplateCompatibleWithKind(
        'registration',
        'Your Loyalty Plus redemption OTP is 123',
      ),
      false,
    );
  });
});
