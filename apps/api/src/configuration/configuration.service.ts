import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import axios from 'axios';
import FormData from 'form-data';
import { PrismaService } from '../prisma/prisma.service';
import { EncryptionService } from './encryption.service';
import { QueueService } from '../queue/queue.service';
import { OracleService } from '../oracle/oracle.service';
import { requireTenantId } from '../tenant/tenant-context';
import { renderEmail } from '../notifications/email-templates';
import {
  formatPhoneNumber,
  isWahaProvider,
  toWahaChatId,
  resolveWahaSendTextUrl,
  buildWahaText,
  buildWahaReceiptText,
  WAHA_DEFAULT_SESSION,
} from '@loyalty/shared';

@Injectable()
export class ConfigurationService {
  private readonly logger = new Logger(ConfigurationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
    private readonly queue: QueueService,
    private readonly oracle: OracleService,
  ) {}

  // ── Loyalty Tiers ──────────────────────────────────────────────────────────

  async getTiers() {
    return this.prisma.loyaltyTier.findMany({ orderBy: { spendFrom: 'asc' } });
  }

  async getTier(id: number) {
    const tier = await this.prisma.loyaltyTier.findUnique({ where: { id } });
    if (!tier) throw new NotFoundException(`Tier ${id} not found`);
    return tier;
  }

  async upsertTier(
    id: number | undefined,
    data: {
      name: string;
      pointsFrom: number;
      pointsTo?: number | null;
      spendFrom: number;
      spendTo?: number | null;
      rewardPercentage: number;
      redeemValue?: number;
      benefits?: Record<string, unknown>;
    },
    changedBy?: string,
  ) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const prismaData: any = {
      ...data,
      benefits: data.benefits ?? undefined,
    };

    if (id) {
      const old = await this.getTier(id);
      const updated = await this.prisma.loyaltyTier.update({ where: { id }, data: prismaData });
      await this.auditLog('loyalty_tiers', String(id), 'UPDATE', changedBy, old, updated);
      this.logger.log({ tierId: id, name: data.name }, 'Tier updated');
      return updated;
    }
    const created = await this.prisma.loyaltyTier.create({ data: prismaData });
    await this.auditLog('loyalty_tiers', String(created.id), 'CREATE', changedBy, null, created);
    this.logger.log({ tierId: created.id, name: data.name }, 'Tier created');
    return created;
  }

  async deleteTier(id: number, changedBy?: string) {
    const old = await this.getTier(id);
    await this.prisma.loyaltyTier.delete({ where: { id } });
    await this.auditLog('loyalty_tiers', String(id), 'DELETE', changedBy, old, null);
    this.logger.log({ tierId: id }, 'Tier deleted');
    return { success: true };
  }

  // ── WhatsApp Config ────────────────────────────────────────────────────────

  async getWhatsAppConfig() {
    const config = await this.prisma.whatsappConfig.findFirst({ where: { id: 1 } });
    if (!config) return null;
    return {
      ...config,
      accessToken: config.accessToken ? '***ENCRYPTED***' : null,
      apiKey: config.apiKey ? this.encryption.decrypt(config.apiKey) : null,
      csrfToken: config.csrfToken ? this.encryption.decrypt(config.csrfToken) : null,
    };
  }

  async updateWhatsAppConfig(
    data: {
      accessToken?: string;
      phoneNumberId?: string;
      businessAccountId?: string;
      templateExpiry?: string;
      templateBirthday?: string;
      templatePointsEarned?: string;
      templateTierUpgrade?: string;
      templateOtp?: string;
      templateOtpRedemption?: string;
      isActive?: boolean;
      apiProvider?: string;
      apiUrl?: string;
      apiKey?: string;
      csrfToken?: string;
      sessionName?: string;
      birthdayVarOrder?: string;
      birthdayVarDispatched?: string;
      regVarOrderNo1?: string;
      regVarDispatched1?: string;
    },
    changedBy?: string,
  ) {
    const updateData: Record<string, unknown> = { ...data };
    if (data.accessToken) {
      updateData['accessToken'] = this.encryption.encrypt(data.accessToken);
    }
    if (data.apiKey) {
      updateData['apiKey'] = this.encryption.encrypt(data.apiKey);
    }
    if (data.csrfToken) {
      updateData['csrfToken'] = this.encryption.encrypt(data.csrfToken);
    }
    if (data.apiUrl) {
      updateData['apiUrl'] = data.apiUrl.trim();
    }
    if (data.apiProvider) {
      updateData['apiProvider'] = data.apiProvider.trim().toLowerCase();
    }
    if (data.sessionName !== undefined) {
      updateData['sessionName'] = data.sessionName?.trim() || null;
    }

    await this.prisma.whatsappConfig.upsert({
      where: { id: 1 },
      update: updateData,
      create: { id: 1, ...updateData },
    });

    await this.auditLog('whatsapp_config', '1', 'UPDATE', changedBy, null, {
      ...updateData,
      accessToken: '[REDACTED]',
      apiKey: '[REDACTED]',
      csrfToken: '[REDACTED]',
    });
    this.logger.log({ changedBy }, 'WhatsApp config updated');
    return { success: true };
  }

  private assertWhatsAppSendConfig(config: {
    apiUrl: string | null;
    apiKey: string | null;
    csrfToken: string | null;
    apiProvider: string;
  }, purpose: string) {
    if (!config?.apiUrl || !config.apiKey) {
      throw new BadRequestException(
        `WhatsApp API URL and X-Api-Key must be configured before ${purpose}.`,
      );
    }
    if (!isWahaProvider(config.apiProvider) && !config.csrfToken) {
      throw new BadRequestException(
        `WhatsApp X-CSRFTOKEN must be configured before ${purpose} (required for WATI/Meta).`,
      );
    }
  }

  private async sendWahaText(opts: {
    apiUrl: string;
    apiKey: string;
    sessionName?: string | null;
    phone: string;
    text: string;
    logContext: Record<string, unknown>;
  }) {
    const session = opts.sessionName?.trim() || WAHA_DEFAULT_SESSION;
    const chatId = toWahaChatId(opts.phone);
    const sendUrl = resolveWahaSendTextUrl(opts.apiUrl);
    try {
      await axios.post(
        sendUrl,
        { session, chatId, text: opts.text },
        {
          headers: {
            'Content-Type': 'application/json',
            accept: 'application/json',
            'X-Api-Key': opts.apiKey,
          },
          timeout: 15000,
        },
      );
    } catch (err) {
      const msg = axios.isAxiosError(err)
        ? `WAHA API error ${err.response?.status}: ${JSON.stringify(err.response?.data)}`
        : String(err);
      throw new BadRequestException(msg);
    }
    this.logger.log(
      { provider: 'waha', session, chatId, ...opts.logContext },
      'WhatsApp sent via WAHA',
    );
    return { session, chatId };
  }

  /**
   * Send WhatsApp for transactional flows (Retail Pro post-sale, registration, etc.).
   * WAHA: send synchronously from the API (same path as OTP — does not depend on the worker).
   * WATI/other: enqueue for the worker.
   */
  async dispatchWhatsApp(payload: {
    to: string;
    customerName: string;
    templateName: string;
    configuredTemplate?: string | null;
    vars?: Record<string, string>;
    customerId?: string;
    notificationType: string;
  }): Promise<{ mode: 'sent' | 'queued' | 'skipped'; jobId?: string | number }> {
    const config = await this.prisma.whatsappConfig.findFirst({ where: { id: 1, isActive: true } });
    if (!config?.apiUrl || !config.apiKey) {
      this.logger.warn(
        { type: payload.notificationType, to: payload.to },
        'WhatsApp dispatch skipped — not configured',
      );
      return { mode: 'skipped' };
    }

    const vars = payload.vars ?? {};

    if (isWahaProvider(config.apiProvider)) {
      const apiKey = this.encryption.decrypt(config.apiKey);
      const text = buildWahaText({
        notificationType: payload.notificationType,
        templateName: payload.templateName,
        // Only use configured message body — never a WATI template slug as text.
        configuredTemplate: payload.configuredTemplate ?? null,
        customerName: payload.customerName,
        vars,
      });
      await this.sendWahaText({
        apiUrl: config.apiUrl,
        apiKey,
        sessionName: config.sessionName,
        phone: payload.to,
        text,
        logContext: {
          type: payload.notificationType,
          customerId: payload.customerId,
          template: payload.templateName,
        },
      });
      await this.prisma.notificationLog.create({
        data: {
          customerId: payload.customerId ?? null,
          type: payload.notificationType,
          channel: 'whatsapp',
          recipient: payload.to,
          content: text.slice(0, 500),
          status: 'sent',
          sentAt: new Date(),
        },
      });
      return { mode: 'sent' };
    }

    const jobId = await this.queue.enqueueWhatsApp({
      to: payload.to,
      templateName: payload.templateName,
      customerName: payload.customerName,
      vars,
      customerId: payload.customerId,
      notificationType: payload.notificationType,
    });
    return { mode: 'queued', jobId };
  }

  async testWhatsApp(to: string, templateName: string) {
    const phone = formatPhoneNumber(to);
    const config = await this.prisma.whatsappConfig.findFirst({ where: { id: 1 } });
    if (!config) throw new BadRequestException('WhatsApp config not found.');
    this.assertWhatsAppSendConfig(config, 'sending a test');

    const apiKey = this.encryption.decrypt(config.apiKey!);

    if (isWahaProvider(config.apiProvider)) {
      const text = buildWahaText({
        notificationType: 'test',
        templateName,
        configuredTemplate: templateName,
        customerName: 'Test User',
        vars: {
          order_number: config.birthdayVarOrder ?? '',
          dispatched_order: config.birthdayVarDispatched ?? '',
        },
      });
      await this.sendWahaText({
        apiUrl: config.apiUrl!,
        apiKey,
        sessionName: config.sessionName,
        phone,
        text,
        logContext: { templateName },
      });
      return { success: true, message: `Test message sent to ${phone}` };
    }

    const csrf = this.encryption.decrypt(config.csrfToken!);
    const form = new FormData();
    form.append('customer_name', 'Test User');
    form.append('phone_number', phone);
    form.append('template_name', templateName);
    form.append('vars', JSON.stringify({
      order_number: config.birthdayVarOrder ?? '',
      dispatched_order: config.birthdayVarDispatched ?? '',
    }));

    try {
      const apiUrl = config.apiUrl!.endsWith('/') ? config.apiUrl! : `${config.apiUrl}/`;
      await axios.post(apiUrl, form, {
        headers: {
          ...form.getHeaders(),
          accept: 'application/json',
          'X-Api-Key': apiKey,
          'X-CSRFTOKEN': csrf,
        },
        timeout: 15000,
      });
    } catch (err) {
      const msg = axios.isAxiosError(err)
        ? `WhatsApp API error ${err.response?.status}: ${JSON.stringify(err.response?.data)}`
        : String(err);
      throw new BadRequestException(msg);
    }

    this.logger.log({ to: phone, templateName }, 'Test WhatsApp sent directly');
    return { success: true, message: `Test message sent to ${phone}` };
  }

  /**
   * Send an OTP: WhatsApp first; if WhatsApp is unavailable / fails, fall back to email
   * (email from the plugin request, or looked up from the customer record by phone).
   */
  async sendOtp(to: string, code: string, customerName?: string, email?: string) {
    return this.sendOtpWithEmailFallback(
      { kind: 'otp', to, code, customerName, email },
      () => this.sendOtpWhatsApp(to, code, customerName),
    );
  }

  private async sendOtpWithEmailFallback(
    opts: {
      kind: 'otp' | 'redemption_otp';
      to: string;
      code: string;
      customerName?: string;
      email?: string;
      points?: string;
    },
    sendWhatsApp: () => Promise<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    // WAHA can take 10s+ to accept a message. Answer the plugin within ~3s; if WhatsApp is still
    // in flight it keeps going in the background and still falls back to email if it fails.
    const FAST_RESPONSE_MS = 3000;
    const waPromise = sendWhatsApp();
    type Settled = { ok: true; value: Record<string, unknown> } | { ok: false; err: unknown } | { pending: true };
    const settled = await Promise.race<Settled>([
      waPromise.then(
        (value): Settled => ({ ok: true, value }),
        (err): Settled => ({ ok: false, err }),
      ),
      new Promise<Settled>((resolve) => setTimeout(() => resolve({ pending: true }), FAST_RESPONSE_MS)),
    ]);
    if ('pending' in settled) {
      waPromise.catch((err) =>
        this.emailFallbackForOtp(opts, err).catch((e) =>
          this.logger.error({ err: e, kind: opts.kind }, 'OTP background delivery failed on all channels'),
        ),
      );
      return { success: true, type: opts.kind, channels: ['whatsapp'], pending: true };
    }
    if (settled.ok) return { ...settled.value, channels: ['whatsapp'] };
    return this.emailFallbackForOtp(opts, settled.err);
  }

  private async emailFallbackForOtp(
    opts: {
      kind: 'otp' | 'redemption_otp';
      to: string;
      code: string;
      customerName?: string;
      email?: string;
      points?: string;
    },
    waErr: unknown,
  ): Promise<Record<string, unknown>> {
    {
      const waMessage = waErr instanceof Error ? waErr.message : String(waErr);
      this.logger.warn({ kind: opts.kind, to: opts.to, error: waMessage }, 'OTP WhatsApp failed — trying email fallback');

      let email = opts.email?.trim() || null;
      let name = opts.customerName;
      if (!email || !name || name === 'Dummy') {
        const found = await this.findCustomerEmailByPhone(opts.to);
        email = email || found.email;
        if (!name || name === 'Dummy') name = found.name || undefined;
      }

      const mail = await this.sendOtpEmail({
        email,
        code: opts.code,
        customerName: name,
        kind: opts.kind,
        points: opts.points,
      });
      if (mail.sent && email) {
        return {
          success: true,
          sentTo: email,
          type: opts.kind,
          channels: ['email'],
          whatsappError: waMessage,
        };
      }
      // No email fallback possible → surface the original WhatsApp error
      throw waErr;
    }
  }

  private async sendOtpWhatsApp(to: string, code: string, customerName?: string) {
    const config = await this.prisma.whatsappConfig.findFirst({ where: { id: 1, isActive: true } });
    if (!config) throw new BadRequestException('WhatsApp config not found or inactive.');
    this.assertWhatsAppSendConfig(config, 'sending OTP');

    if (!isWahaProvider(config.apiProvider) && !config.templateOtp) {
      throw new BadRequestException(
        'OTP WhatsApp template not configured. Set it in Configuration → WhatsApp → OTP Verification Template.',
      );
    }

    const phone = formatPhoneNumber(to);
    const apiKey = this.encryption.decrypt(config.apiKey!);

    if (isWahaProvider(config.apiProvider)) {
      const text = buildWahaText({
        notificationType: 'otp',
        templateName: config.templateOtp ?? undefined,
        configuredTemplate: config.templateOtp,
        customerName: customerName || 'Customer',
        vars: { code, body_1: code, url_1: code },
      });
      await this.sendWahaText({
        apiUrl: config.apiUrl!,
        apiKey,
        sessionName: config.sessionName,
        phone,
        text,
        logContext: { type: 'otp' },
      });
      return { success: true, sentTo: phone, type: 'otp' as const };
    }

    const csrf = this.encryption.decrypt(config.csrfToken!);
    const form = new FormData();
    form.append('customer_name', customerName || 'Customer');
    form.append('phone_number', phone);
    form.append('template_name', config.templateOtp!);
    form.append('vars', JSON.stringify({ body_1: code, url_1: code }));

    try {
      const apiUrl = config.apiUrl!.endsWith('/') ? config.apiUrl! : `${config.apiUrl}/`;
      await axios.post(apiUrl, form, {
        headers: {
          ...form.getHeaders(),
          accept: 'application/json',
          'X-Api-Key': apiKey,
          'X-CSRFTOKEN': csrf,
        },
        timeout: 15000,
      });
    } catch (err) {
      const msg = axios.isAxiosError(err)
        ? `WhatsApp API error ${err.response?.status}: ${JSON.stringify(err.response?.data)}`
        : String(err);
      throw new BadRequestException(msg);
    }

    this.logger.log({ to: phone, template: config.templateOtp }, 'OTP WhatsApp sent directly');
    return { success: true, sentTo: phone };
  }

  /**
   * Send OTP for points redemption.
   * If purpose is enrollment/registration/verify/new_customer, send regular OTP
   * (or welcome when no code) so Retail Pro add-customer never gets "redemption OTP" text.
   */
  async sendRedemptionOtp(
    to: string,
    code: string,
    customerName?: string,
    purpose?: string,
    email?: string,
    points?: string,
  ) {
    const normalizedPurpose = (purpose ?? '').toLowerCase().trim();
    const isEnrollmentPurpose = ['enrollment', 'registration', 'register', 'new_customer', 'verify', 'verification'].includes(
      normalizedPurpose,
    );
    return this.sendOtpWithEmailFallback(
      {
        kind: isEnrollmentPurpose && code?.trim() ? 'otp' : 'redemption_otp',
        to,
        code,
        customerName,
        email,
        points,
      },
      () => this.sendRedemptionOtpWhatsApp(to, code, customerName, purpose),
    );
  }

  private async sendRedemptionOtpWhatsApp(
    to: string,
    code: string,
    customerName?: string,
    purpose?: string,
  ): Promise<Record<string, unknown>> {
    const normalizedPurpose = (purpose ?? '').toLowerCase().trim();
    const isEnrollment = ['enrollment', 'registration', 'register', 'new_customer', 'verify', 'verification'].includes(
      normalizedPurpose,
    );
    if (isEnrollment) {
      if (code?.trim()) {
        return this.sendOtpWhatsApp(to, code, customerName);
      }
      const phone = formatPhoneNumber(to);
      return this.dispatchWhatsApp({
        to: phone,
        customerName: customerName || 'Customer',
        templateName: 'registration',
        configuredTemplate: null,
        notificationType: 'registration',
        vars: {},
      }).then((r) => ({ success: true, sentTo: phone, type: 'registration' as const, mode: r.mode }));
    }

    const config = await this.prisma.whatsappConfig.findFirst({ where: { id: 1, isActive: true } });
    if (!config) throw new BadRequestException('WhatsApp config not found or inactive.');
    this.assertWhatsAppSendConfig(config, 'sending OTP');

    if (!isWahaProvider(config.apiProvider) && !config.templateOtpRedemption) {
      throw new BadRequestException(
        'Redemption OTP WhatsApp template not configured. Set it in Configuration → WhatsApp → Points Redemption OTP Template.',
      );
    }

    const phone = formatPhoneNumber(to);
    const apiKey = this.encryption.decrypt(config.apiKey!);

    if (isWahaProvider(config.apiProvider)) {
      const text = buildWahaText({
        notificationType: 'redemption_otp',
        templateName: config.templateOtpRedemption ?? undefined,
        configuredTemplate: config.templateOtpRedemption,
        customerName: customerName || 'Customer',
        vars: { code, body_1: code, url_1: code },
      });
      await this.sendWahaText({
        apiUrl: config.apiUrl!,
        apiKey,
        sessionName: config.sessionName,
        phone,
        text,
        logContext: { type: 'redemption_otp' },
      });
      return { success: true, sentTo: phone, type: 'redemption_otp' as const };
    }

    const csrf = this.encryption.decrypt(config.csrfToken!);
    const form = new FormData();
    form.append('customer_name', customerName || 'Customer');
    form.append('phone_number', phone);
    form.append('template_name', config.templateOtpRedemption!);
    form.append('vars', JSON.stringify({ body_1: code, url_1: code }));

    try {
      const apiUrl = config.apiUrl!.endsWith('/') ? config.apiUrl! : `${config.apiUrl}/`;
      await axios.post(apiUrl, form, {
        headers: {
          ...form.getHeaders(),
          accept: 'application/json',
          'X-Api-Key': apiKey,
          'X-CSRFTOKEN': csrf,
        },
        timeout: 15000,
      });
    } catch (err) {
      const msg = axios.isAxiosError(err)
        ? `WhatsApp API error ${err.response?.status}: ${JSON.stringify(err.response?.data)}`
        : String(err);
      throw new BadRequestException(msg);
    }

    this.logger.log({ to: phone, template: config.templateOtpRedemption }, 'Redemption OTP WhatsApp sent directly');
    return { success: true, sentTo: phone };
  }

  // ── WhatsApp Transaction Receipt ───────────────────────────────────────────

  async sendReceipt(data: {
    to: string;
    customerName?: string;
    storeName?: string;
    transactionNo?: string;
    date?: string;
    items: { name: string; qty: number; unitPrice: number; total: number }[];
    subtotal: number;
    discount?: number;
    tax: number;
    gross: number;
  }) {
    const config = await this.prisma.whatsappConfig.findFirst({ where: { id: 1, isActive: true } });
    if (!config) throw new BadRequestException('WhatsApp config not found or inactive.');
    this.assertWhatsAppSendConfig(config, 'sending a receipt');

    const phone = formatPhoneNumber(data.to);
    const apiKey = this.encryption.decrypt(config.apiKey!);

    if (isWahaProvider(config.apiProvider)) {
      const text = buildWahaReceiptText(data);
      await this.sendWahaText({
        apiUrl: config.apiUrl!,
        apiKey,
        sessionName: config.sessionName,
        phone,
        text,
        logContext: { type: 'receipt', transactionNo: data.transactionNo },
      });
      return { success: true, sentTo: phone };
    }

    // WATI document path
    const pdfBuffer = await this.buildReceiptPdf(data);
    const tenantMatch = config.apiUrl!.match(/wati\.io\/(\d+)\//);
    if (!tenantMatch) {
      throw new BadRequestException('Could not parse WATI tenant ID from the configured API URL.');
    }
    const tenantId = tenantMatch[1];
    const csrf = this.encryption.decrypt(config.csrfToken!);

    const form = new FormData();
    form.append('file', pdfBuffer, { filename: 'receipt.pdf', contentType: 'application/pdf' });
    form.append(
      'caption',
      `Hi ${data.customerName || 'Valued Customer'}, thank you for shopping at ${data.storeName || 'our store'}! ` +
      `Your receipt for transaction ${data.transactionNo || ''} is attached. We appreciate your business! 🛍️`,
    );

    const sendUrl = `https://live-mt-server.wati.io/${tenantId}/api/v1/sendDocument/${phone}`;
    try {
      await axios.post(sendUrl, form, {
        headers: { ...form.getHeaders(), 'X-Api-Key': apiKey, 'X-CSRFTOKEN': csrf },
        timeout: 25000,
      });
    } catch (err) {
      const msg = axios.isAxiosError(err)
        ? `WATI sendDocument error ${err.response?.status}: ${JSON.stringify(err.response?.data)}`
        : String(err);
      throw new BadRequestException(msg);
    }

    this.logger.log({ to: phone, transactionNo: data.transactionNo }, 'Receipt WhatsApp sent');
    return { success: true, sentTo: phone };
  }

  private buildReceiptPdf(data: {
    customerName?: string;
    storeName?: string;
    transactionNo?: string;
    date?: string;
    items: { name: string; qty: number; unitPrice: number; total: number }[];
    subtotal: number;
    discount?: number;
    tax: number;
    gross: number;
  }): Promise<Buffer> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const PDFDocument = require('pdfkit') as typeof import('pdfkit');
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      // A5 size (148 × 210 mm), comfortable for a receipt
      const doc = new PDFDocument({ margin: 40, size: 'A5' });
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const usableW = doc.page.width - 80; // 40 left + 40 right margin
      const left    = 40;
      const right   = left + usableW;

      // ── Store / header ─────────────────────────────────────────
      doc.fontSize(16).font('Helvetica-Bold')
        .text(data.storeName || 'Receipt', { align: 'center' });
      doc.fontSize(9).font('Helvetica')
        .text('Official Transaction Receipt', { align: 'center' });
      doc.moveDown(0.4);
      doc.moveTo(left, doc.y).lineTo(right, doc.y).lineWidth(1).stroke();
      doc.moveDown(0.5);

      // ── Meta info ──────────────────────────────────────────────
      const dateStr = data.date ? new Date(data.date).toLocaleString('en-PK') : new Date().toLocaleString('en-PK');
      doc.fontSize(9).font('Helvetica');
      doc.text(`Receipt No : ${data.transactionNo || '—'}`);
      doc.text(`Date       : ${dateStr}`);
      doc.text(`Customer   : ${data.customerName || '—'}`);
      doc.moveDown(0.5);

      // ── Items table header ─────────────────────────────────────
      doc.moveTo(left, doc.y).lineTo(right, doc.y).stroke();
      doc.moveDown(0.3);
      const col = { item: left, qty: left + 195, price: left + 235, total: left + 305 };
      doc.font('Helvetica-Bold').fontSize(8);
      const hdrY = doc.y;
      doc.text('Description', col.item,  hdrY, { continued: true, width: 185 });
      doc.text('Qty',         col.qty,   hdrY, { continued: true, width: 35 });
      doc.text('Unit',        col.price, hdrY, { continued: true, width: 65 });
      doc.text('Total',       col.total, hdrY, { width: 55 });
      doc.moveDown(0.3);
      doc.moveTo(left, doc.y).lineTo(right, doc.y).stroke();
      doc.moveDown(0.3);

      // ── Items rows ─────────────────────────────────────────────
      doc.font('Helvetica').fontSize(8);
      for (const item of data.items) {
        const y = doc.y;
        const name = (item.name || '—').substring(0, 32);
        doc.text(name,                              col.item,  y, { continued: true, width: 185 });
        doc.text(String(item.qty),                  col.qty,   y, { continued: true, width: 35 });
        doc.text(Number(item.unitPrice).toFixed(2), col.price, y, { continued: true, width: 65 });
        doc.text(Number(item.total).toFixed(2),     col.total, y, { width: 55 });
        doc.moveDown(0.25);
      }
      doc.moveDown(0.3);
      doc.moveTo(left, doc.y).lineTo(right, doc.y).stroke();
      doc.moveDown(0.5);

      // ── Totals ─────────────────────────────────────────────────
      const tLabelX = right - 150;
      const tValueX = right - 55;
      const tRow = (label: string, value: number, bold = false) => {
        const y = doc.y;
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
        doc.text(label,                       tLabelX, y, { continued: true, width: 90 });
        doc.text(Number(value).toFixed(2),    tValueX, y, { width: 55, align: 'right' });
        doc.moveDown(0.3);
      };
      tRow('Subtotal',            data.subtotal);
      if (data.discount && data.discount > 0) tRow('Loyalty Discount', -data.discount);
      tRow('Tax',                 data.tax);
      doc.moveTo(tLabelX, doc.y).lineTo(right, doc.y).stroke();
      doc.moveDown(0.3);
      tRow('GRAND TOTAL',         data.gross, true);

      // ── Footer ─────────────────────────────────────────────────
      doc.moveDown(1);
      doc.moveTo(left, doc.y).lineTo(right, doc.y).stroke();
      doc.moveDown(0.5);
      doc.font('Helvetica').fontSize(8)
        .text('Thank you for your purchase! We look forward to seeing you again.', { align: 'center' });
      doc.moveDown(0.2);
      doc.fontSize(7).fillColor('#888888')
        .text('This is a computer-generated receipt and requires no signature.', { align: 'center' });

      doc.end();
    });
  }

  // ── SMS Config ─────────────────────────────────────────────────────────────

  async getSmsConfig() {
    const config = await this.prisma.smsConfig.findFirst({ where: { id: 1 } });
    if (!config) return null;
    return { ...config, authToken: config.authToken ? '***ENCRYPTED***' : null };
  }

  async updateSmsConfig(
    data: { accountSid?: string; authToken?: string; fromNumber?: string; isActive?: boolean },
    changedBy?: string,
  ) {
    const updateData: Record<string, unknown> = { ...data };
    if (data.authToken) {
      updateData['authToken'] = this.encryption.encrypt(data.authToken);
    }
    await this.prisma.smsConfig.upsert({
      where: { id: 1 },
      update: updateData,
      create: { id: 1, ...updateData },
    });
    await this.auditLog('sms_config', '1', 'UPDATE', changedBy, null, { ...updateData, authToken: '[REDACTED]' });
    return { success: true };
  }

  // ── Email Config ───────────────────────────────────────────────────────────

  async getEmailConfig() {
    const config = await this.prisma.emailConfig.findFirst({ where: { id: 1 } });
    if (!config) return null;
    const c = config as Record<string, unknown>;
    return {
      ...c,
      smtpPass: c['smtpPass'] ? this.encryption.decryptIfNeeded(c['smtpPass'] as string) : null,
    };
  }

  async updateEmailConfig(
    data: {
      smtpHost?: string;
      smtpPort?: number;
      smtpUser?: string;
      smtpPass?: string;
      smtpSecure?: string;
      fromEmail?: string;
      fromName?: string;
      alertEmail?: string;
      emailBody?: string;
      expiryEmailBody?: string;
      expiryWindowValue?: number;
      expiryWindowUnit?: string;
      pointsEarningBase?: string;
      enrollmentDiscountPct?: number;
      enrollmentDiscountActive?: boolean;
      isActive?: boolean;
    },
    changedBy?: string,
  ) {
    const updateData: Record<string, unknown> = {
      ...data,
      ...(data.smtpHost        && { smtpHost:        data.smtpHost.trim() }),
      ...(data.smtpUser        && { smtpUser:        data.smtpUser.trim() }),
      ...(data.fromEmail       && { fromEmail:       data.fromEmail.trim() }),
      ...(data.alertEmail      && { alertEmail:      data.alertEmail.trim() }),
      ...(data.emailBody       !== undefined && { emailBody:       data.emailBody }),
      ...(data.expiryEmailBody !== undefined && { expiryEmailBody: data.expiryEmailBody }),
      ...(data.expiryWindowValue !== undefined && { expiryWindowValue: data.expiryWindowValue }),
      ...(data.expiryWindowUnit  !== undefined && { expiryWindowUnit:  data.expiryWindowUnit }),
      ...(data.pointsEarningBase !== undefined && { pointsEarningBase: data.pointsEarningBase }),
      ...(data.enrollmentDiscountPct    !== undefined && { enrollmentDiscountPct:    data.enrollmentDiscountPct }),
      ...(data.enrollmentDiscountActive !== undefined && { enrollmentDiscountActive: data.enrollmentDiscountActive }),
    };
    if (data.smtpPass) {
      updateData['smtpPass'] = this.encryption.encrypt(data.smtpPass);
    }
    await this.prisma.emailConfig.upsert({
      where: { id: 1 },
      update: updateData,
      create: { id: 1, provider: 'smtp', ...updateData },
    });
    await this.auditLog('email_config', '1', 'UPDATE', changedBy, null, { ...updateData, smtpPass: '[REDACTED]' });
    return { success: true };
  }

  // ── Points Expiry Manual Trigger (dev/test only) ──────────────────────────

  async triggerExpiryJob(asOf?: string) {
    if (process.env['NODE_ENV'] === 'production') {
      throw new BadRequestException('This endpoint is not available in production.');
    }

    const today = asOf ? new Date(asOf) : new Date();
    today.setHours(23, 59, 59, 999);

    const expiredRows = await this.prisma.pointsExpiry.findMany({
      where: {
        isExpired: false,
        pointsRemaining: { gt: 0 },
        expiryDate: { lte: today },
      },
      include: { customer: true },
    });

    const emailConfig = await this.prisma.emailConfig.findFirst({
      where: { id: 1, isActive: true },
    });

    let processed = 0;
    let emailsQueued = 0;
    const results: Array<{
      customerId: string;
      customerName: string;
      customerEmail: string | null;
      pointsExpired: number;
      expiryDate: string;
    }> = [];

    for (const row of expiredRows) {
      const pointsToExpire = row.pointsRemaining;
      const expiryDateStr = row.expiryDate.toISOString().slice(0, 10);

      try {
        await this.prisma.$transaction(async (tx) => {
          const customer = await tx.customer.findUniqueOrThrow({
            where: { id: row.customerId },
          });

          const newBalance = Math.max(0, customer.totalPoints - pointsToExpire);

          await tx.customer.update({
            where: { id: row.customerId },
            data: { totalPoints: newBalance },
          });

          await tx.pointsLedger.create({
            data: {
              customerId: row.customerId,
              pointsChange: -pointsToExpire,
              runningBalance: newBalance,
              reason: 'EXPIRY',
              referenceId: String(row.id),
              notes: `DEV TRIGGER — Batch earned ${row.earningDate.toISOString().slice(0, 10)}: ${row.pointsAmount} earned, ${row.pointsAmount - pointsToExpire} redeemed, ${pointsToExpire} expired`,
            },
          });

          await tx.pointsExpiry.update({
            where: { id: row.id },
            data: { isExpired: true, pointsRemaining: 0 },
          });
        });

        processed++;

        if (row.customer.email && emailConfig?.smtpHost) {
          const html = this.buildExpiryEmailHtml(
            row.customer.name,
            pointsToExpire,
            expiryDateStr,
            emailConfig.expiryEmailBody ?? null,
          );
          await this.sendEmailDirect(
            row.customer.email,
            `Your ${pointsToExpire} loyalty points have expired`,
            html,
          );
          emailsQueued++;
        }

        results.push({
          customerId: row.customerId,
          customerName: row.customer.name,
          customerEmail: row.customer.email ?? null,
          pointsExpired: pointsToExpire,
          expiryDate: expiryDateStr,
        });
      } catch (err) {
        this.logger.error({ err, rowId: String(row.id) }, 'DEV trigger: failed to expire row');
      }
    }

    this.logger.log({ processed, emailsQueued, asOf: today.toISOString() }, 'DEV expiry trigger completed');
    return { processed, emailsQueued, results };
  }

  // ── Forensic Alert Manual Trigger ─────────────────────────────────────────

  async triggerForensicCheck() {
    const suspects = await this.prisma.$queryRaw<
      Array<{
        customer_name: string;
        mobile_number: string;
        tx_count: number;
        first_tx_date: Date;
        last_tx_date: Date;
        stores: string[];
        total_amount: number;
      }>
    >`
      SELECT
        c.name as customer_name,
        c.country_code || c.mobile_number as mobile_number,
        COUNT(t.id)::int as tx_count,
        MIN(t.transaction_date) as first_tx_date,
        MAX(t.transaction_date) as last_tx_date,
        ARRAY_AGG(DISTINCT t.store) FILTER (WHERE t.store IS NOT NULL) as stores,
        SUM(t.sale_amount)::float as total_amount
      FROM transactions t
      JOIN customers c ON c.id = t.customer_id AND c.tenant_id = ${requireTenantId()}::uuid
      WHERE t.tenant_id = ${requireTenantId()}::uuid
        AND t.transaction_date >= NOW() - INTERVAL '3 days'
      GROUP BY c.country_code, c.mobile_number, c.name
      HAVING COUNT(t.id) >= 5
    `;

    const emailConfig = await this.prisma.emailConfig.findFirst({ where: { id: 1 } });

    if (!emailConfig?.alertEmail || !emailConfig.isActive) {
      return {
        suspects: suspects.length,
        alertsSent: 0,
        reason: 'Email notifications are disabled or alertEmail is not configured',
      };
    }

    let alertsSent = 0;
    let skipped = 0;

    for (const s of suspects) {
      // Only skip if a successful email was already sent in the last 24 hours.
      // If a previous attempt created a record but failed to send, retry this time.
      const existing = await this.prisma.forensicAlert.findFirst({
        where: {
          mobileNumber: s.mobile_number,
          emailSent: true,
          alertDate: { gte: new Date(Date.now() - 86400000) },
        },
      });

      if (existing) { skipped++; continue; }

      // Create the record first with emailSent:false, update to true only after successful send
      const alert = await this.prisma.forensicAlert.create({
        data: {
          mobileNumber: s.mobile_number,
          transactionCount: s.tx_count,
          firstTransactionDate: s.first_tx_date,
          lastTransactionDate: s.last_tx_date,
          stores: s.stores ?? [],
          totalAmount: s.total_amount,
          emailSent: false,
        },
      });

      const name = s.customer_name ?? 'N/A';
      const mobile = s.mobile_number;

      const customBody = emailConfig.emailBody?.trim();
      const html = customBody
        ? this.buildBodyFromTemplate(customBody, { customer_name: s.customer_name, mobile_number: s.mobile_number })
        : this.buildDefaultForensicHtml(s);

      await this.sendEmailDirect(
        emailConfig.alertEmail,
        `Forensic Alert: Suspicious Activity — ${name} (${mobile})`,
        html,
      );

      // Mark email as successfully sent
      await this.prisma.forensicAlert.update({
        where: { id: alert.id },
        data: { emailSent: true },
      });

      alertsSent++;
    }

    this.logger.log({ suspects: suspects.length, alertsSent, skipped }, 'Manual forensic check completed');
    return { suspects: suspects.length, alertsSent, skipped };
  }

  // ── SMTP Test Email (direct send, no queue) ───────────────────────────────

  /**
   * External / free-form email API.
   * Queues by default (worker sends + updates notification_logs). Pass sync:true to send now.
   */
  async sendExternalEmail(input: {
    to: string;
    subject: string;
    body?: string;
    html?: string;
    from?: string;
    fromName?: string;
    customerId?: string;
    sync?: boolean;
    type?: string;
  }) {
    const to = (input.to || '').trim();
    const subject = (input.subject || '').trim();
    if (!to || !this.isValidEmail(to.split(',')[0]?.trim())) {
      throw new BadRequestException('Valid "to" email is required');
    }
    if (!subject) throw new BadRequestException('"subject" is required');

    const htmlRaw = (input.html || '').trim();
    const bodyRaw = (input.body || '').trim();
    if (!htmlRaw && !bodyRaw) {
      throw new BadRequestException('Provide "html" or "body"');
    }

    const escape = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const html =
      htmlRaw ||
      `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
        <p style="white-space:pre-wrap;font-size:14px;color:#374151;line-height:1.7;">${escape(bodyRaw)}</p>
      </div>`;

    const config = await this.getActiveEmailConfig();
    if (!config) {
      throw new BadRequestException('SMTP is not configured or is disabled');
    }

    const fromEmail = (input.from || config.fromEmail || '').trim();
    const fromName = (input.fromName || config.fromName || 'LoyaltyPlus').trim();
    if (fromEmail && !this.isValidEmail(fromEmail)) {
      throw new BadRequestException('Invalid "from" email');
    }

    const notificationType = (input.type || 'external').trim() || 'external';
    const customerId = input.customerId?.trim() || undefined;

    // Always create a notification log so the Notifications page shows the attempt
    const log = await this.prisma.notificationLog.create({
      data: {
        customerId: customerId ?? null,
        type: notificationType,
        channel: 'email',
        recipient: to,
        content: subject,
        status: input.sync ? 'sending' : 'queued',
      },
    });

    if (input.sync) {
      try {
        await this.sendEmailDirect(to, subject, html, { fromEmail, fromName });
        await this.prisma.notificationLog.update({
          where: { id: log.id },
          data: { status: 'sent', sentAt: new Date() },
        });
        return {
          success: true,
          mode: 'sent',
          logId: String(log.id),
          to,
          from: fromEmail,
          subject,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await this.prisma.notificationLog.update({
          where: { id: log.id },
          data: { status: 'failed', errorMessage: msg, sentAt: new Date() },
        });
        throw new BadRequestException(`SMTP send failed: ${msg}`);
      }
    }

    try {
      const jobId = await this.queue.enqueueEmail({
        to,
        subject,
        html,
        customerId,
        notificationType,
        existingLogId: String(log.id),
        fromEmail,
        fromName,
      });
      return {
        success: true,
        mode: 'queued',
        jobId,
        logId: String(log.id),
        to,
        from: fromEmail,
        subject,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await this.prisma.notificationLog.update({
        where: { id: log.id },
        data: { status: 'failed', errorMessage: `Queue error: ${msg}`, sentAt: new Date() },
      });
      throw new BadRequestException(`Failed to queue email: ${msg}`);
    }
  }

  async sendTestEmail(recipientOverride?: string) {
    const config = await this.prisma.emailConfig.findFirst({ where: { id: 1 } });

    if (!config?.smtpHost || !config.smtpUser || !config.smtpPass || !config.fromEmail) {
      throw new BadRequestException(
        'SMTP configuration is incomplete. Please save Host, Username, Password, and From Email first.',
      );
    }

    const host = config.smtpHost.trim();
    const user = config.smtpUser.trim();
    const fromEmail = config.fromEmail.trim();
    const to = recipientOverride?.trim() || config.alertEmail?.trim() || fromEmail;

    const password = this.encryption.decrypt(config.smtpPass);
    const port = config.smtpPort ?? 587;
    const secure = config.smtpSecure === 'ssl';

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass: password },
      ...(config.smtpSecure === 'tls' ? { requireTLS: true } : {}),
    });

    const bodyText = config.emailBody?.trim() || 'This is a test email from LoyaltyPlus. If you received this, your SMTP credentials are configured correctly.';

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:500px;margin:0 auto;padding:24px;">
        <div style="background:#16a34a;color:#fff;padding:16px 24px;border-radius:8px 8px 0 0;text-align:center;">
          <h2 style="margin:0;">SMTP Test Email</h2>
        </div>
        <div style="border:1px solid #e5e7eb;border-top:none;padding:24px;border-radius:0 0 8px 8px;">
          <p style="white-space:pre-wrap;">${bodyText}</p>
          <p style="color:#6b7280;font-size:12px;margin-top:24px;">Sent at: ${new Date().toLocaleString()}</p>
        </div>
      </div>`;

    try {
      await transporter.sendMail({
        from: `"${(config.fromName ?? 'LoyaltyPlus').trim()}" <${fromEmail}>`,
        to,
        subject: 'LoyaltyPlus — SMTP Test Email',
        html,
      });
      this.logger.log({ to }, 'Test email sent directly via SMTP');
      return { success: true, sentTo: to };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error({ to, error: msg }, 'Test email send failed');
      throw new BadRequestException(`SMTP send failed: ${msg}`);
    }
  }

  async verifySmtpConnection() {
    const config = await this.prisma.emailConfig.findFirst({ where: { id: 1 } });

    if (!config?.smtpHost || !config.smtpUser || !config.smtpPass) {
      throw new BadRequestException(
        'SMTP configuration incomplete. Please save Host, Username, and Password first.',
      );
    }

    const host = config.smtpHost.trim();
    const user = config.smtpUser.trim();
    const password = this.encryption.decrypt(config.smtpPass);
    const port = config.smtpPort ?? 587;
    const secure = config.smtpSecure === 'ssl';

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass: password },
      ...(config.smtpSecure === 'tls' ? { requireTLS: true } : {}),
    });

    try {
      await transporter.verify();
      return { success: true, message: 'SMTP connection verified successfully.' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new BadRequestException(`SMTP connection failed: ${msg}`);
    }
  }

  // ── Email Delivery Logs ────────────────────────────────────────────────────

  async getRecentEmailLogs() {
    const rows = await this.prisma.notificationLog.findMany({
      where: { channel: 'email' },
      orderBy: { sentAt: 'desc' },
      take: 10,
      select: {
        id: true,
        recipient: true,
        content: true,
        status: true,
        errorMessage: true,
        sentAt: true,
      },
    });
    return rows.map((r) => ({ ...r, id: r.id.toString() }));
  }

  // ── Customer emails — same events as WhatsApp (templates: notifications/email-templates.ts) ─

  private isValidEmail(email?: string | null): email is string {
    return !!email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  }

  private async getActiveEmailConfig() {
    const config = await this.prisma.emailConfig.findFirst({ where: { id: 1, isActive: true } });
    if (!config?.smtpHost || !config.smtpUser || !config.smtpPass || !config.fromEmail) return null;
    return config;
  }

  /**
   * Queue a branded email (welcome / transaction / tier upgrade) when the customer has an email
   * address and SMTP is configured. Never throws — email must not block WhatsApp or the sale webhook.
   */
  async dispatchCustomerEmail(payload: {
    customerId: string;
    email?: string | null;
    customerName: string;
    kind: 'registration' | 'transaction' | 'tier_upgrade';
    vars?: Record<string, string>;
    tier?: string;
  }): Promise<{ mode: 'queued' | 'skipped'; reason?: string }> {
    const logSkipped = async (reason: string) => {
      try {
        await this.prisma.notificationLog.create({
          data: {
            customerId: payload.customerId,
            type: payload.kind,
            channel: 'email',
            recipient: payload.email?.trim() || null,
            content: payload.kind,
            status: 'skipped',
            errorMessage: reason,
          },
        });
      } catch (e) {
        this.logger.warn({ err: e }, 'Failed to write skipped email log');
      }
    };

    if (!this.isValidEmail(payload.email)) {
      await logSkipped('Customer has no valid email');
      return { mode: 'skipped', reason: 'no-valid-email' };
    }
    const to = payload.email.trim();

    try {
      const config = await this.getActiveEmailConfig();
      if (!config) {
        await logSkipped('SMTP not configured or disabled');
        return { mode: 'skipped', reason: 'smtp-not-configured' };
      }

      const { subject, html } = renderEmail(payload.kind, {
        customerName: payload.customerName,
        brand: config.fromName?.trim() || 'Loyalty Plus',
        vars: payload.vars,
        tier: payload.tier,
      });

      // Log as 'queued' immediately; the worker flips it to sent / failed.
      const log = await this.prisma.notificationLog.create({
        data: {
          customerId: payload.customerId,
          type: payload.kind,
          channel: 'email',
          recipient: to,
          content: subject,
          status: 'queued',
        },
      });
      try {
        await this.queue.enqueueEmail({
          to,
          subject,
          html,
          customerId: payload.customerId,
          notificationType: payload.kind,
          existingLogId: String(log.id),
        });
      } catch (qErr) {
        await this.prisma.notificationLog.update({
          where: { id: log.id },
          data: { status: 'failed', errorMessage: `Queue error: ${qErr instanceof Error ? qErr.message : String(qErr)}` },
        });
        throw qErr;
      }
      this.logger.log({ customerId: payload.customerId, kind: payload.kind }, 'Customer email queued');
      return { mode: 'queued' };
    } catch (err) {
      this.logger.error({ err, customerId: payload.customerId, kind: payload.kind }, 'Customer email dispatch failed');
      return { mode: 'skipped', reason: 'error' };
    }
  }

  /**
   * Send the welcome (registration) WhatsApp + email exactly once per customer.
   * Atomically claims `welcomeSentAt`, so it is safe to call from every webhook path
   * (new customer, existing customer updated, first transaction). Never throws.
   * Email is queued (fast); WhatsApp runs in the background so callers aren't blocked.
   */
  async sendWelcomeOnce(customer: {
    id: string;
    name: string;
    email?: string | null;
    mobileNumber: string;
    countryCode: string;
  }): Promise<boolean> {
    try {
      const claimed = await this.prisma.customer.updateMany({
        where: { id: customer.id, welcomeSentAt: null },
        data: { welcomeSentAt: new Date() },
      });
      if (claimed.count === 0) return false;
    } catch (err) {
      this.logger.error({ err, customerId: customer.id }, 'Failed to claim welcome-sent flag');
      return false;
    }

    // Email → queued backend job (logged queued/skipped, worker marks sent/failed)
    await this.dispatchCustomerEmail({
      customerId: customer.id,
      email: customer.email,
      customerName: customer.name,
      kind: 'registration',
    });

    // WhatsApp → separate, non-blocking
    void (async () => {
      try {
        const waConfig = await this.prisma.whatsappConfig.findFirst({ where: { id: 1, isActive: true } });
        if (!waConfig?.apiUrl || !(waConfig.templatePointsEarned || isWahaProvider(waConfig.apiProvider))) {
          await this.prisma.notificationLog.create({
            data: {
              customerId: customer.id,
              type: 'registration',
              channel: 'whatsapp',
              recipient: customer.mobileNumber,
              content: 'registration',
              status: 'skipped',
              errorMessage: 'WhatsApp not configured or disabled',
            },
          });
          return;
        }
        await this.dispatchWhatsApp({
          to: formatPhoneNumber(customer.mobileNumber, customer.countryCode),
          templateName: waConfig.templatePointsEarned || 'registration',
          configuredTemplate: waConfig.templatePointsEarned,
          customerName: customer.name,
          vars: {
            order_no_1: waConfig.regVarOrderNo1 ?? '',
            dispatched_order1: waConfig.regVarDispatched1 ?? '',
          },
          customerId: customer.id,
          notificationType: 'registration',
        });
      } catch (err) {
        this.logger.error({ err, customerId: customer.id }, 'Welcome WhatsApp failed');
      }
    })();

    return true;
  }

  /**
   * OTP / redemption-OTP email — sent directly over SMTP (time-critical, no queue).
   * Never throws; returns whether the email was actually delivered to SMTP.
   */
  async sendOtpEmail(opts: {
    email?: string | null;
    code: string;
    customerName?: string;
    kind: 'otp' | 'redemption_otp';
    points?: string;
  }): Promise<{ sent: boolean; reason?: string }> {
    if (!this.isValidEmail(opts.email)) return { sent: false, reason: 'no-valid-email' };
    try {
      const config = await this.getActiveEmailConfig();
      if (!config) return { sent: false, reason: 'smtp-not-configured' };

      const { subject, html } = renderEmail(opts.kind, {
        customerName: opts.customerName || 'Customer',
        brand: config.fromName?.trim() || 'Loyalty Plus',
        code: opts.code,
        minutes: opts.kind === 'redemption_otp' ? 10 : 5,
        points: opts.points,
      });
      await this.sendEmailDirect(opts.email.trim(), subject, html);
      await this.logOtpEmail(opts.kind, opts.email.trim(), subject, 'sent');
      return { sent: true };
    } catch (err) {
      this.logger.error({ err, kind: opts.kind }, 'OTP email failed');
      await this.logOtpEmail(opts.kind, opts.email.trim(), opts.kind, 'failed', err instanceof Error ? err.message : String(err));
      return { sent: false, reason: 'error' };
    }
  }

  private async logOtpEmail(kind: string, to: string, content: string, status: string, error?: string) {
    try {
      await this.prisma.notificationLog.create({
        data: { type: kind, channel: 'email', recipient: to, content, status, errorMessage: error ?? null },
      });
    } catch (e) {
      this.logger.warn({ err: e }, 'Failed to write OTP email log');
    }
  }

  /** Look up a customer's email by phone number (for redemption OTP when the plugin omits email). */
  private async findCustomerEmailByPhone(to: string): Promise<{ email: string | null; name: string | null }> {
    const digits = to.replace(/[^0-9]/g, '');
    if (digits.length < 7) return { email: null, name: null };
    const tail = digits.slice(-10);
    const customer = await this.prisma.customer.findFirst({
      where: { mobileNumber: { endsWith: tail } },
      select: { email: true, name: true },
    });
    return { email: customer?.email ?? null, name: customer?.name ?? null };
  }

  // ── Direct SMTP Send (bypasses Bull queue) ────────────────────────────────

  private async sendEmailDirect(
    to: string,
    subject: string,
    html: string,
    overrides?: { fromEmail?: string; fromName?: string },
  ): Promise<void> {
    const config = await this.prisma.emailConfig.findFirst({ where: { id: 1 } });
    if (!config?.smtpHost || !config.smtpUser || !config.smtpPass || !config.fromEmail) {
      this.logger.warn({ to }, 'sendEmailDirect: SMTP not fully configured, skipping');
      throw new BadRequestException('SMTP not fully configured');
    }

    const transporter = nodemailer.createTransport({
      host: config.smtpHost.trim(),
      port: config.smtpPort ?? 587,
      secure: config.smtpSecure === 'ssl',
      auth: { user: config.smtpUser.trim(), pass: this.encryption.decrypt(config.smtpPass) },
      ...(config.smtpSecure === 'tls' ? { requireTLS: true } : {}),
    });

    const fromEmail = (overrides?.fromEmail || config.fromEmail).trim();
    const fromName = (overrides?.fromName || config.fromName || 'LoyaltyPlus').trim();

    await transporter.sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      to,
      subject,
      html,
    });

    this.logger.log({ to, subject }, 'Direct SMTP email sent');
  }

  // ── Expiry Email Helper ───────────────────────────────────────────────────

  private buildExpiryEmailHtml(
    customerName: string,
    points: number,
    expiryDate: string,
    templateBody: string | null,
  ): string {
    if (templateBody?.trim()) {
      const body = templateBody
        .replace(/\{customername\}/gi, customerName)
        .replace(/\{points\}/gi, String(points))
        .replace(/\{expiry_date\}/gi, expiryDate);
      return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
  <p style="white-space:pre-wrap;font-size:14px;color:#374151;line-height:1.7;">${body}</p>
</div>`;
    }

    const generatedAt = new Date().toLocaleString();
    return `<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 0;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
        <tr><td style="background:#d97706;padding:24px 32px;text-align:center;">
          <p style="margin:0;font-size:13px;color:#fef3c7;letter-spacing:2px;text-transform:uppercase;">LoyaltyPlus</p>
          <h1 style="margin:8px 0 0;color:#ffffff;font-size:22px;">Points Expired</h1>
          <p style="margin:6px 0 0;color:#fef3c7;font-size:14px;">Your loyalty points have expired</p>
        </td></tr>
        <tr><td style="padding:32px;">
          <p style="margin:0 0 16px;font-size:15px;color:#111827;">Dear ${customerName},</p>
          <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;">
            We want to let you know that <strong>${points} loyalty points</strong> in your account expired on <strong>${expiryDate}</strong>.
          </p>
          <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;margin-bottom:24px;">
            <tr style="background:#f9fafb;"><td style="padding:10px 14px;border:1px solid #e5e7eb;font-weight:600;width:45%;">Points Expired</td><td style="padding:10px 14px;border:1px solid #e5e7eb;color:#d97706;font-weight:bold;">${points}</td></tr>
            <tr><td style="padding:10px 14px;border:1px solid #e5e7eb;font-weight:600;background:#f9fafb;">Expiry Date</td><td style="padding:10px 14px;border:1px solid #e5e7eb;">${expiryDate}</td></tr>
          </table>
          <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;">
            Keep shopping with us to earn new points and enjoy exclusive rewards. We look forward to seeing you again soon!
          </p>
          <p style="margin:0;font-size:14px;color:#374151;">Warm regards,<br><strong>LoyaltyPlus Team</strong></p>
        </td></tr>
        <tr><td style="background:#f9fafb;padding:16px 32px;border-top:1px solid #e5e7eb;text-align:center;">
          <p style="margin:0;font-size:11px;color:#9ca3af;">
            This is an automated notification from LoyaltyPlus sent on ${generatedAt}.<br>Do not reply to this email.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
  }

  // ── Forensic Email Helpers ────────────────────────────────────────────────

  private buildBodyFromTemplate(
    template: string,
    suspect: { customer_name: string; mobile_number: string },
  ): string {
    const body = template
      .replace(/\{customername\}/gi, suspect.customer_name ?? 'N/A')
      .replace(/\{phoneno\}/gi, suspect.mobile_number)
      .replace(/\{date\}/gi, new Date().toLocaleString());

    return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
  <p style="white-space:pre-wrap;font-size:14px;color:#374151;line-height:1.7;">${body}</p>
</div>`;
  }

  private buildDefaultForensicHtml(s: {
    customer_name: string;
    mobile_number: string;
    tx_count: number;
    first_tx_date: Date;
    last_tx_date: Date;
    stores: string[];
    total_amount: number;
  }): string {
    const name = s.customer_name ?? 'N/A';
    const mobile = s.mobile_number;
    const stores = (s.stores ?? []).join(', ') || 'N/A';
    const firstDate = new Date(s.first_tx_date).toLocaleString();
    const lastDate = new Date(s.last_tx_date).toLocaleString();
    const generatedAt = new Date().toLocaleString();

    return `<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 0;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
        <tr><td style="background:#dc2626;padding:24px 32px;text-align:center;">
          <p style="margin:0;font-size:13px;color:#fecaca;letter-spacing:2px;text-transform:uppercase;">LoyaltyPlus Forensic Monitor</p>
          <h1 style="margin:8px 0 0;color:#ffffff;font-size:22px;">Forensic Alert</h1>
          <p style="margin:6px 0 0;color:#fecaca;font-size:14px;">Suspicious Activity Detected</p>
        </td></tr>
        <tr><td style="padding:32px;">
          <p style="margin:0 0 16px;font-size:15px;color:#111827;">Dear Admin,</p>
          <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;">
            Our automated forensic monitoring system has flagged a customer account for <strong>suspicious transaction activity</strong>.
          </p>
          <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;margin-bottom:24px;">
            <tr style="background:#f9fafb;"><td style="padding:10px 14px;border:1px solid #e5e7eb;font-weight:600;width:45%;">Customer Name</td><td style="padding:10px 14px;border:1px solid #e5e7eb;">${name}</td></tr>
            <tr><td style="padding:10px 14px;border:1px solid #e5e7eb;font-weight:600;background:#f9fafb;">Mobile Number</td><td style="padding:10px 14px;border:1px solid #e5e7eb;">${mobile}</td></tr>
            <tr style="background:#f9fafb;"><td style="padding:10px 14px;border:1px solid #e5e7eb;font-weight:600;">Transaction Count (3 days)</td><td style="padding:10px 14px;border:1px solid #e5e7eb;color:#dc2626;font-weight:bold;">${s.tx_count}</td></tr>
            <tr><td style="padding:10px 14px;border:1px solid #e5e7eb;font-weight:600;background:#f9fafb;">Total Amount</td><td style="padding:10px 14px;border:1px solid #e5e7eb;">${s.total_amount.toFixed(2)}</td></tr>
            <tr style="background:#f9fafb;"><td style="padding:10px 14px;border:1px solid #e5e7eb;font-weight:600;">First Transaction</td><td style="padding:10px 14px;border:1px solid #e5e7eb;">${firstDate}</td></tr>
            <tr><td style="padding:10px 14px;border:1px solid #e5e7eb;font-weight:600;background:#f9fafb;">Last Transaction</td><td style="padding:10px 14px;border:1px solid #e5e7eb;">${lastDate}</td></tr>
            <tr style="background:#f9fafb;"><td style="padding:10px 14px;border:1px solid #e5e7eb;font-weight:600;">Stores Visited</td><td style="padding:10px 14px;border:1px solid #e5e7eb;">${stores}</td></tr>
          </table>
          <p style="margin:0;font-size:14px;color:#374151;">Regards,<br><strong>LoyaltyPlus Forensic Monitor</strong></p>
        </td></tr>
        <tr><td style="background:#f9fafb;padding:16px 32px;border-top:1px solid #e5e7eb;text-align:center;">
          <p style="margin:0;font-size:11px;color:#9ca3af;">
            This is an automated alert generated by LoyaltyPlus Forensic Monitor on ${generatedAt}.<br>Do not reply.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
  }

  // ── Oracle — Config ───────────────────────────────────────────────────────────

  async getOracleConfig(): Promise<{
    host: string; port: number; dbUser: string; service: string; subsidiarySid: string | null; password: string;
  }> {
    const row = await this.prisma.oracleConfig.findFirst({ where: { id: 1 } });
    if (row) {
      return {
        host:          row.host,
        port:          row.port,
        dbUser:        row.dbUser,
        service:       row.service,
        subsidiarySid: row.subsidiarySid ?? null,
        password:      row.password ? this.encryption.decryptIfNeeded(row.password) : '',
      };
    }
    // Fall back to env vars as defaults
    return {
      host:          process.env['ORACLE_HOST']     ?? '',
      port:          parseInt(process.env['ORACLE_PORT'] ?? '1521', 10),
      dbUser:        process.env['ORACLE_USER']     ?? '',
      service:       process.env['ORACLE_SERVICE']  ?? '',
      subsidiarySid: process.env['RETAILPRO_SUBSIDIARY_SID'] ?? null,
      password:      '',
    };
  }

  async saveOracleConfig(data: {
    host: string; port: number; dbUser: string; password?: string; service: string; subsidiarySid?: string;
  }): Promise<{ success: boolean }> {
    const existing = await this.prisma.oracleConfig.findFirst({ where: { id: 1 } });
    const password = data.password
      ? this.encryption.encrypt(data.password)
      : (existing?.password ?? '');

    const subsidiarySid =
      data.subsidiarySid !== undefined
        ? (data.subsidiarySid.trim() || null)
        : (existing?.subsidiarySid ?? null);

    await this.prisma.oracleConfig.upsert({
      where:  { id: 1 },
      update: { host: data.host, port: data.port, dbUser: data.dbUser, password, service: data.service, subsidiarySid },
      create: { id: 1, host: data.host, port: data.port, dbUser: data.dbUser, password, service: data.service, subsidiarySid },
    });

    // Reinitialize Oracle pool with new credentials
    const plainPassword = data.password ?? (existing ? this.encryption.decrypt(existing.password) : '');
    if (data.host && data.dbUser && plainPassword && data.service) {
      await this.oracle.reinitialize(data.host, data.port, data.dbUser, plainPassword, data.service);
    }

    this.logger.log({ host: data.host, service: data.service }, 'Oracle config saved and pool reinitialized');
    return { success: true };
  }

  async testOracleConnection(data: {
    host: string; port: number; dbUser: string; password?: string; service: string;
  }): Promise<{ success: boolean; message: string }> {
    let pwd = data.password;
    if (!pwd) {
      const saved = await this.prisma.oracleConfig.findFirst({ where: { id: 1 } });
      if (!saved?.password) {
        return { success: false, message: 'No password provided and none saved. Enter a password to test.' };
      }
      pwd = this.encryption.decrypt(saved.password);
    }
    try {
      const conn = await (await import('oracledb')).getConnection({
        user:          data.dbUser,
        password:      pwd,
        connectString: `${data.host}:${data.port}/${data.service}`,
      });
      await conn.close();
      return { success: true, message: 'Connection successful — Oracle database is reachable.' };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, message };
    }
  }

  /** Retail Pro SBS_SID: saved Oracle config first, then RETAILPRO_SUBSIDIARY_SID env. */
  private async resolveSubsidiarySid(): Promise<string | null> {
    const dbConfig = await this.prisma.oracleConfig.findFirst({ where: { id: 1 } });
    const fromDb = dbConfig?.subsidiarySid?.trim();
    if (fromDb) return fromDb;
    const fromEnv = process.env['RETAILPRO_SUBSIDIARY_SID']?.trim();
    return fromEnv || null;
  }

  // ── Oracle — Stores ──────────────────────────────────────────────────────────

  async getStoresFromOracle(): Promise<{ store_no: string; store_name: string }[]> {
    const subsidiarySid = await this.resolveSubsidiarySid();

    if (!subsidiarySid) {
      this.logger.warn('Subsidiary SID not configured — cannot fetch stores');
      return [];
    }
    if (!this.oracle.isConnected) {
      this.logger.warn('Oracle pool not available — cannot fetch stores');
      return [];
    }
    try {
      const rows = await this.oracle.getStores(subsidiarySid);
      this.logger.log({ count: rows.length }, 'Stores loaded from Oracle');
      return rows;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error({ message }, 'Failed to fetch stores from Oracle');
      return [];
    }
  }

  async getOracleStatus(): Promise<{ connected: boolean; lastError: string | null; subsidiarySid: string | null }> {
    const status = this.oracle.getStatus();
    return {
      ...status,
      subsidiarySid: await this.resolveSubsidiarySid(),
    };
  }

  // ── RetailPro Prism — Stores ────────────────────────────────────────────────

  async getRetailProStores(): Promise<{ sid: string; store_name: string; store_number: string; store_code: string }[]> {
    const baseUrl = process.env['RETAILPRO_BASE_URL'];
    const subsidiarySid = await this.resolveSubsidiarySid();

    if (!baseUrl) {
      this.logger.warn('RETAILPRO_BASE_URL not configured — returning empty store list');
      return [];
    }

    const url = `${baseUrl.replace(/\/$/, '')}/v1/rest/store`;
    const params: Record<string, string> = {
      cols: 'sid,store_name,store_number,store_code,active,subsidiary_sid,active_price_level_sid',
      filter: `(active,eq,true)${subsidiarySid ? `AND(subsidiary_sid,eq,${subsidiarySid})` : ''}`,
      sort: 'store_code,asc',
    };

    try {
      const response = await axios.get(url, { params, timeout: 8000 });
      const data = response.data;
      // Prism wraps results in { Records: [...] } or returns an array directly
      const records: Record<string, string>[] = Array.isArray(data) ? data : (data?.Records ?? data?.records ?? []);
      return records.map((r) => ({
        sid:          r['sid']          ?? '',
        store_name:   r['store_name']   ?? '',
        store_number: r['store_number'] ?? '',
        store_code:   r['store_code']   ?? '',
      }));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error({ message }, 'Failed to fetch stores from RetailPro Prism');
      return [];
    }
  }

  // ── Audit Log ──────────────────────────────────────────────────────────────

  private async auditLog(
    entity: string,
    entityId: string,
    action: string,
    changedBy: string | undefined,
    oldValue: unknown,
    newValue: unknown,
  ) {
    await this.prisma.auditLog.create({
      data: {
        entity,
        entityId,
        action,
        changedBy: changedBy ?? 'system',
        oldValue: oldValue ? JSON.stringify(oldValue) : null,
        newValue: newValue ? JSON.stringify(newValue) : null,
      },
    });
  }
}
