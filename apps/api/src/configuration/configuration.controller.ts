import {
  Controller,
  Get,
  Put,
  Post,
  Delete,
  Param,
  Body,
  ParseIntPipe,
  Headers,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConfigurationService } from './configuration.service';
import { Public } from '../auth/public.decorator';
import { TenantsService } from '../tenant/tenants.service';

@Controller('configuration')
export class ConfigurationController {
  constructor(
    private readonly configurationService: ConfigurationService,
    private readonly config: ConfigService,
    private readonly tenants: TenantsService,
  ) {}

  /** Accept tenant API keys, or the legacy env API_KEY mapped to the default client. */
  private async assertApiKey(headers: Record<string, string | string[] | undefined>) {
    const rawAuth = headers['authorization'];
    const auth = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
    const rawKey = headers['x-api-key'];
    const headerKey = Array.isArray(rawKey) ? rawKey[0] : rawKey;
    const key = headerKey ?? auth?.replace(/^Bearer\s+/i, '');
    if (!key) {
      throw new UnauthorizedException('Invalid or missing API key. Pass x-api-key or Authorization: Bearer <API_KEY>.');
    }
    const tenantId = await this.tenants.resolveApiKey(key);
    if (tenantId) return;
    const validKey = this.config.get<string>('API_KEY');
    if (validKey && key === validKey) return;
    throw new UnauthorizedException('Invalid or missing API key. Pass x-api-key or Authorization: Bearer <API_KEY>.');
  }

  // ── Tiers ──────────────────────────────────────────────────────────────────

  @Get('loyalty-tiers')
  getTiers() {
    return this.configurationService.getTiers();
  }

  @Put('loyalty-tiers')
  upsertTier(
    @Body()
    body: {
      id?: number;
      name: string;
      pointsFrom: number;
      pointsTo?: number | null;
      spendFrom: number;
      spendTo?: number | null;
      rewardPercentage: number;
      redeemValue?: number;
      benefits?: Record<string, unknown>;
    },
    @Headers('x-changed-by') changedBy?: string,
  ) {
    return this.configurationService.upsertTier(body.id, body, changedBy);
  }

  @Delete('loyalty-tiers/:id')
  deleteTier(
    @Param('id', ParseIntPipe) id: number,
    @Headers('x-changed-by') changedBy?: string,
  ) {
    return this.configurationService.deleteTier(id, changedBy);
  }

  // ── WhatsApp ───────────────────────────────────────────────────────────────

  @Get('whatsapp')
  getWhatsAppConfig() {
    return this.configurationService.getWhatsAppConfig();
  }

  @Put('whatsapp')
  updateWhatsAppConfig(
    @Body() body: Record<string, unknown>,
    @Headers('x-changed-by') changedBy?: string,
  ) {
    return this.configurationService.updateWhatsAppConfig(body as Parameters<ConfigurationService['updateWhatsAppConfig']>[0], changedBy);
  }

  @Post('whatsapp/test')
  testWhatsApp(@Body() body: { to: string; template_name: string }) {
    return this.configurationService.testWhatsApp(body.to, body.template_name);
  }

  @Post('whatsapp/send-otp')
  sendOtp(@Body() body: { to: string; code: string; customer_name?: string; purpose?: string; email?: string }) {
    // purpose=registration|enrollment → still regular OTP (welcome is via customer/transaction webhook)
    // WhatsApp first; falls back to email (body.email or the customer's stored email) when WhatsApp fails.
    return this.configurationService.sendOtp(body.to, body.code, body.customer_name, body.email);
  }

  @Post('whatsapp/send-redemption-otp')
  sendRedemptionOtp(
    @Body() body: { to: string; code: string; customer_name?: string; purpose?: string; email?: string; points?: string },
  ) {
    // purpose=registration|enrollment|verify → regular OTP / welcome (not "redemption OTP")
    return this.configurationService.sendRedemptionOtp(
      body.to,
      body.code,
      body.customer_name,
      body.purpose,
      body.email,
      body.points,
    );
  }

  @Post('whatsapp/send-receipt')
  sendReceipt(@Body() body: {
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
    return this.configurationService.sendReceipt(body);
  }

  // ── SMS ────────────────────────────────────────────────────────────────────

  @Get('sms')
  getSmsConfig() {
    return this.configurationService.getSmsConfig();
  }

  @Put('sms')
  updateSmsConfig(
    @Body() body: Record<string, unknown>,
    @Headers('x-changed-by') changedBy?: string,
  ) {
    return this.configurationService.updateSmsConfig(body as Parameters<ConfigurationService['updateSmsConfig']>[0], changedBy);
  }

  // ── Email ──────────────────────────────────────────────────────────────────

  @Get('email')
  getEmailConfig() {
    return this.configurationService.getEmailConfig();
  }

  @Put('email')
  updateEmailConfig(
    @Body() body: Record<string, unknown>,
    @Headers('x-changed-by') changedBy?: string,
  ) {
    return this.configurationService.updateEmailConfig(body as Parameters<ConfigurationService['updateEmailConfig']>[0], changedBy);
  }

  @Post('test-email')
  testEmail(@Body() body: { to?: string }) {
    return this.configurationService.sendTestEmail(body?.to);
  }

  /**
   * External send-email API (API key auth — no JWT required).
   * Body: { to, subject, body|html, from?, fromName?, customerId?, sync? }
   */
  @Public()
  @Post('send-email')
  async sendEmail(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body()
    body: {
      to: string;
      subject: string;
      body?: string;
      html?: string;
      from?: string;
      fromName?: string;
      customerId?: string;
      sync?: boolean;
      type?: string;
    },
  ) {
    await this.assertApiKey(headers);
    return this.configurationService.sendExternalEmail(body);
  }

  @Post('verify-smtp')
  verifySmtp() {
    return this.configurationService.verifySmtpConnection();
  }

  @Get('email-logs')
  getRecentEmailLogs() {
    return this.configurationService.getRecentEmailLogs();
  }

  @Post('trigger-forensic-alert')
  triggerForensicAlert() {
    return this.configurationService.triggerForensicCheck();
  }

  @Post('trigger-expiry-job')
  triggerExpiryJob(@Body() body: { asOf?: string }) {
    return this.configurationService.triggerExpiryJob(body?.asOf);
  }

  // ── Oracle DB Config ────────────────────────────────────────────────────────

  @Get('oracle')
  getOracleConfig() {
    return this.configurationService.getOracleConfig();
  }

  @Post('oracle')
  saveOracleConfig(
    @Body() body: { host: string; port: number; dbUser: string; password?: string; service: string; subsidiarySid?: string },
  ) {
    return this.configurationService.saveOracleConfig(body);
  }

  @Post('oracle/test')
  testOracleConnection(
    @Body() body: { host: string; port: number; dbUser: string; password?: string; service: string },
  ) {
    return this.configurationService.testOracleConnection(body);
  }

  // ── Stores (Oracle) ─────────────────────────────────────────────────────────

  @Get('stores')
  getStores() {
    return this.configurationService.getStoresFromOracle();
  }

  @Get('oracle-status')
  getOracleStatus() {
    return this.configurationService.getOracleStatus();
  }

  // ── RetailPro Stores ────────────────────────────────────────────────────────

  @Get('retailpro/stores')
  getRetailProStores() {
    return this.configurationService.getRetailProStores();
  }

}
