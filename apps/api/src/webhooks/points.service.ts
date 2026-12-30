import { Injectable, Logger, BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ConfigurationService } from '../configuration/configuration.service';
import {
  calculatePoints,
  formatPhoneNumber,
  isWahaProvider,
  resolveWebBaseUrl,
  TransactionItemDto,
} from '@loyalty/shared';
import { LoyaltyTier, Customer, Prisma } from '@prisma/client';
import { SegmentationService } from '../segmentation/segmentation.service';
import { requireTenantId } from '../tenant/tenant-context';
import { buildSurveyUrl } from '../tenant/survey-token';

export interface ProcessTransactionResult {
  success: boolean;
  pointsEarned: number;
  pointsRedeemed: number;
  newTier: string;
  previousTier: string | null;
  tierUpgraded: boolean;
  customerId: string;
  isNewCustomer: boolean;
  enrollmentDiscountPct: number;
  enrollmentDiscountAmount: number;
}

export interface ProcessReturnResult {
  success: boolean;
  pointsReversed: number;
  pointsRestored: number;
  newBalance: number;
  newTier: string;
  previousTier: string | null;
  customerId: string;
  originalTransactionId: string | null;
  returnAmount: number;
  ratio: number;
}

@Injectable()
export class PointsService {
  private readonly logger = new Logger(PointsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configuration: ConfigurationService,
    private readonly segmentationService: SegmentationService,
  ) {}

  /**
   * Process a sale transaction atomically:
   * 1. Find or create customer
   * 2. Determine tier
   * 3. Calculate points
   * 4. Update customer + create transaction + ledger + expiry entries
   * 5. Notify via WhatsApp queue
   */
  async processTransaction(params: {
    retailproTransactionId: string;
    custSid?: string;
    customerMobile: string;
    customerName: string;
    saleAmount: number;
    grossAmount?: number;
    netAmount?: number;
    taxAmount?: number | null;
    redeemPoints?: number;
    transactionDate: Date;
    store: string;
    region: string;
    receiptNo?: string;
    outlet?: string;
    countryCode?: string;
    items?: TransactionItemDto[];
    text?: string;
    totalDiscount?: number;
  }): Promise<ProcessTransactionResult> {
    const { retailproTransactionId, custSid, customerMobile, customerName, saleAmount, grossAmount, netAmount, taxAmount, redeemPoints = 0, countryCode = '92' } = params;

    const result = await this.runLockedTransaction(retailproTransactionId, async (tx) => {
      // Look up customer: prefer cust_sid (retailproId) for accuracy, fall back to mobile
      let customer = custSid
        ? await tx.customer.findFirst({
            where: {
              OR: [
                { retailproId: custSid },
                { mobileNumber: customerMobile, countryCode },
              ],
            },
            include: { tier: true },
          })
        : await tx.customer.findFirst({
            where: { mobileNumber: customerMobile, countryCode },
            include: { tier: true },
          });

      const isNewCustomer = !customer;

      // Reject transaction if the customer is blocked
      if (customer && customer.status === 'blocked') {
        throw new BadRequestException(`Customer ${customer.name} (${customer.mobileNumber}) is blocked. Transactions cannot be posted for blocked customers.`);
      }

      if (!customer) {
        const tier = await this.getDefaultTier(tx as typeof this.prisma);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        customer = await (tx.customer.create as any)({
          data: {
            retailproId: custSid ?? null,
            name: customerName,
            mobileNumber: customerMobile,
            countryCode,
            tierId: tier.id,
            store: params.store,
            region: params.region,
            segment: 'new',
          },
          include: { tier: true },
        });
        this.logger.log(
          { customerId: customer!.id, mobile: customerMobile, custSid },
          'New customer created via webhook',
        );
      } else if (custSid && !customer.retailproId) {
        // Back-fill cust_sid if customer was previously created without it
        await tx.customer.update({
          where: { id: customer.id },
          data: { retailproId: custSid },
        });
        this.logger.log({ customerId: customer.id, custSid }, 'Back-filled cust_sid on existing customer');
      }

      // Non-null assertion: customer is guaranteed assigned at this point
      const c = customer!;

      const currentTierName = c.tier?.name ?? null;

      // Validate redemption: customer must have enough points
      if (redeemPoints > 0 && c.totalPoints < redeemPoints) {
        throw new BadRequestException(
          `Insufficient points: customer has ${c.totalPoints}, requested to redeem ${redeemPoints}`,
        );
      }

      // Read email config once — used for both earning base and expiry window
      const emailCfg = await tx.emailConfig.findFirst({ where: { id: 1 } });
      const earningBase = emailCfg?.pointsEarningBase ?? 'net_amount';
      const earningAmount =
        earningBase === 'gross_amount' ? (grossAmount ?? saleAmount) :
        earningBase === 'net_amount'   ? (netAmount   ?? saleAmount) :
        saleAmount;

      const rewardPct = Number(c.tier?.rewardPercentage ?? 0);

      // Count prior transactions — used for enrollment discount and engagement score
      const txCount = await tx.transaction.count({
        where: { customerId: c.id, status: 'completed' },
      });

      // Apply enrollment bonus on first purchase (txCount === 0), regardless of how customer was created
      const enrollmentBonusPct = (txCount === 0 && (emailCfg?.enrollmentDiscountPct ?? 0) > 0)
        ? (emailCfg?.enrollmentDiscountPct ?? 0)
        : 0;

      const effectivePct = enrollmentBonusPct > 0 ? enrollmentBonusPct : rewardPct;
      const pointsEarned = effectivePct > 0 ? calculatePoints(earningAmount, effectivePct) : 0;

      // Keep discount fields for webhook response (POS info)
      const enrollmentDiscountPct = enrollmentBonusPct;
      const enrollmentDiscountAmount = enrollmentDiscountPct > 0
        ? Math.round(saleAmount * enrollmentDiscountPct / 100)
        : 0;

      // Calculate new lifetime values — use gross_amount for spend tracking if provided, else sale_amount
      const newLifetimeSale = Number(c.lifetimeSale) + (grossAmount ?? saleAmount);
      const newLifetimePoints = c.lifetimePoints + pointsEarned;
      const newTotalPoints = c.totalPoints - redeemPoints + pointsEarned;

      // Find the correct tier for new lifetime sale
      const newTier = await this.determineTier(tx as typeof this.prisma, newLifetimeSale);

      // Create the transaction record
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const transaction = await (tx.transaction.create as any)({
        data: {
          retailproTransactionId,
          customerId: c.id,
          transactionDate: params.transactionDate,
          saleAmount,
          pointsEarned,
          pointsRedeemed: redeemPoints,
          redemptionAmount: redeemPoints,   // 1 point = 1 PKR
          transactionType: 'sale',
          store: params.store,
          region: params.region,
          receiptNo: params.receiptNo,
          outlet: params.outlet,
          taxAmount: taxAmount ?? null,
          grossAmount: grossAmount ?? null,
          totalDiscount: params.totalDiscount ?? null,
          status: 'completed',
          text: params.text ?? null,
        },
      });

      // Update customer (segment recalculated after transaction is persisted)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (tx.customer.update as any)({
        where: { id: c.id },
        data: {
          lifetimeSale: newLifetimeSale,
          lifetimePoints: newLifetimePoints,
          totalPoints: newTotalPoints,
          tierId: newTier.id,
          lastVisitDate: params.transactionDate,
          name: customerName,
          ...(params.region ? { region: params.region } : {}),
          ...(params.store  ? { store:  params.store  } : {}),
        },
      });

      await this.segmentationService.updateCustomerSegment(
        c.id,
        tx as unknown as Prisma.TransactionClient,
      );

      // Save line items if provided
      if (params.items && params.items.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (tx as any).transactionItem.createMany({
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          data: params.items.map((item: any) => ({
            transactionId: transaction.id,
            sku: item.sku ?? null,
            description: item.description ?? null,
            qty: item.qty ?? 0,
            unitPrice: item.unit_price ?? 0,
            itemDiscount: item.item_discount ?? null,
            totalPrice: item.total_price ?? 0,
            taxAmount: item.tax_amount ?? null,
            grossAmount: item.gross_amount ?? null,
            netAmount: item.net_amount ?? null,
            dcs: item.dcs ?? null,
          })),
        });
      }

      // Points ledger: redemption entry first (so running balance is correct)
      let balanceAfterRedeem = c.totalPoints;
      if (redeemPoints > 0) {
        balanceAfterRedeem = c.totalPoints - redeemPoints;
        await tx.pointsLedger.create({
          data: {
            customerId: c.id,
            transactionId: transaction.id,
            pointsChange: -redeemPoints,
            runningBalance: balanceAfterRedeem,
            reason: 'REDEEMED',
            referenceId: retailproTransactionId,
          },
        });
        // FIFO: consume oldest-expiring batches first so the expiry job never
        // deducts points the customer has already spent
        await this.consumePointsFIFO(tx, c.id, redeemPoints);
      }

      // Points ledger: earned entry
      await tx.pointsLedger.create({
        data: {
          customerId: c.id,
          transactionId: transaction.id,
          pointsChange: pointsEarned,
          runningBalance: balanceAfterRedeem + pointsEarned,
          reason: 'EARNED',
          referenceId: retailproTransactionId,
        },
      });

      // Points expiry entry; pointsRemaining tracks unconsumed points.
      // Expiry window is read from EmailConfig (configurable via admin UI).
      // Falls back to 365 days if not configured.
      const today = new Date();
      const windowValue = emailCfg?.expiryWindowValue ?? 365;
      const windowUnit  = emailCfg?.expiryWindowUnit  ?? 'days';
      const msMap: Record<string, number> = {
        minutes: 60 * 1000,
        hours:   60 * 60 * 1000,
        days:    24 * 60 * 60 * 1000,
      };
      const expiryDate = new Date(today.getTime() + windowValue * (msMap[windowUnit] ?? msMap['days']));
      await tx.pointsExpiry.create({
        data: {
          customerId: c.id,
          pointsAmount: pointsEarned,
          pointsRemaining: pointsEarned,
          earningDate: today,
          expiryDate,
        },
      });

      this.logger.log(
        {
          customerId: c.id,
          transactionId: transaction.id,
          pointsEarned,
          runningBalance: newTotalPoints,
          saleAmount,
          tierFrom: currentTierName,
          tierTo: newTier.name,
        },
        'Points earned',
      );

      return {
        customer: c,
        transaction,
        pointsEarned,
        redeemPoints,
        newTier,
        previousTierName: currentTierName,
        newTotalPoints,
        isNewCustomer,
        enrollmentDiscountPct,
        enrollmentDiscountAmount,
      };
    });

    const tierUpgraded = result.newTier.name !== result.previousTierName;

    // Welcome (WhatsApp + email) once per customer — email is a queued job, WhatsApp is background.
    await this.configuration.sendWelcomeOnce(result.customer);

    // Transaction / tier emails: queued backend jobs (fast) — never block the Retail Pro response.
    void this.notifyCustomerEmails(result, tierUpgraded).catch((err) =>
      this.logger.error({ err, customerId: result.customer.id }, 'Customer email notifications failed'),
    );

    // WhatsApp (WAHA can take 10s+) runs separately in the background.
    void (async () => {
    // Post-transaction WhatsApp (includes points earned) — WAHA sync like OTP so Retail Pro
    // does not depend on the worker/Redis queue for delivery.
    try {
      const waConfig = await this.prisma.whatsappConfig.findFirst({ where: { id: 1, isActive: true } });
      if (waConfig?.apiUrl && (waConfig.templateTierUpgrade || isWahaProvider(waConfig.apiProvider))) {
        const phone = formatPhoneNumber(result.customer.mobileNumber, result.customer.countryCode);
        const vars = this.buildTransactionNotifyVars(result);
        const dispatch = await this.configuration.dispatchWhatsApp({
          to: phone,
          templateName: waConfig.templateTierUpgrade || 'transaction',
          configuredTemplate: waConfig.templateTierUpgrade,
          customerName: result.customer.name,
          vars,
          customerId: result.customer.id,
          notificationType: 'transaction',
        });
        this.logger.log(
          {
            customerId: result.customer.id,
            phone,
            mode: dispatch.mode,
            pointsEarned: result.pointsEarned,
          },
          'Transaction WhatsApp dispatched',
        );
      }
    } catch (err) {
      this.logger.error({ err, customerId: result.customer.id }, 'Failed to send transaction WhatsApp');
    }

    if (tierUpgraded) {
      try {
        await this.enqueueTierUpgradeNotification(result.customer, result.newTier.name);
      } catch (err) {
        this.logger.error({ err, customerId: result.customer.id }, 'Failed to send tier-upgrade WhatsApp');
      }
    }
    })().catch((err) =>
      this.logger.error({ err, customerId: result.customer.id }, 'Background WhatsApp notifications failed'),
    );

    return {
      success: true,
      pointsEarned: result.pointsEarned,
      pointsRedeemed: result.redeemPoints,
      newTier: result.newTier.name,
      previousTier: result.previousTierName,
      tierUpgraded,
      customerId: result.customer.id,
      isNewCustomer: result.isNewCustomer,
      enrollmentDiscountPct: result.enrollmentDiscountPct,
      enrollmentDiscountAmount: result.enrollmentDiscountAmount,
    };
  }

  /**
   * Process a return (full or partial).
   * Business rule: do NOT deduct loyalty points on returns — only record the return
   * and reduce lifetime sale for tier tracking. Points balance stays unchanged.
   */
  async processReturn(params: {
    retailproTransactionId: string;
    originalTransactionId?: string;
    custSid?: string;
    customerMobile: string;
    customerName: string;
    returnAmount: number;
    grossAmount?: number;
    netAmount?: number;
    taxAmount?: number | null;
    transactionDate: Date;
    store: string;
    region: string;
    receiptNo?: string;
    outlet?: string;
    countryCode?: string;
    items?: TransactionItemDto[];
    text?: string;
    totalDiscount?: number;
  }): Promise<ProcessReturnResult> {
    const {
      retailproTransactionId,
      originalTransactionId,
      custSid,
      customerMobile,
      customerName,
      countryCode = '92',
    } = params;

    const returnAmount = Math.max(
      0,
      params.netAmount ?? params.grossAmount ?? params.returnAmount ?? 0,
    );

    if (returnAmount <= 0) {
      throw new BadRequestException('Return amount must be greater than zero.');
    }

    const result = await this.runLockedTransaction(retailproTransactionId, async (tx) => {
      const customer = custSid
        ? await tx.customer.findFirst({
            where: {
              OR: [
                { retailproId: custSid },
                { mobileNumber: customerMobile, countryCode },
              ],
            },
            include: { tier: true },
          })
        : await tx.customer.findFirst({
            where: { mobileNumber: customerMobile, countryCode },
            include: { tier: true },
          });

      if (!customer) {
        throw new BadRequestException(
          `Customer not found for return (mobile ${customerMobile}).`,
        );
      }
      if (customer.status === 'blocked') {
        throw new BadRequestException(
          `Customer ${customer.name} (${customer.mobileNumber}) is blocked. Returns cannot be posted.`,
        );
      }

      const c = customer;
      const previousTierName = c.tier?.name ?? null;
      const originalKey = originalTransactionId?.trim() || null;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let original: any = null;
      if (originalKey) {
        original = await (tx.transaction.findFirst as any)({
          where: {
            retailproTransactionId: originalKey,
            customerId: c.id,
            transactionType: 'sale',
          },
        });
        if (!original) {
          original = await (tx.transaction.findFirst as any)({
            where: { retailproTransactionId: originalKey, customerId: c.id },
          });
        }
      }

      // Policy: never deduct / restore points on return
      const pointsToReverse = 0;
      const pointsToRestore = 0;
      const ratio = original
        ? Math.min(1, returnAmount / Math.max(1, Number(original.grossAmount ?? original.saleAmount ?? 0)))
        : 1;
      const newTotalPoints = c.totalPoints;
      const newLifetimeSale = Math.max(0, Number(c.lifetimeSale) - returnAmount);
      const newLifetimePoints = c.lifetimePoints;
      const newTier = await this.determineTier(tx as typeof this.prisma, newLifetimeSale);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const returnTx = await (tx.transaction.create as any)({
        data: {
          retailproTransactionId,
          customerId: c.id,
          transactionDate: params.transactionDate,
          saleAmount: returnAmount,
          pointsEarned: 0,
          pointsRedeemed: 0,
          redemptionAmount: 0,
          transactionType: 'return',
          originalRetailproId: original?.retailproTransactionId ?? originalKey,
          store: params.store,
          region: params.region,
          receiptNo: params.receiptNo,
          outlet: params.outlet,
          taxAmount: params.taxAmount ?? null,
          grossAmount: params.grossAmount ?? null,
          totalDiscount: params.totalDiscount ?? null,
          status: 'completed',
          text: params.text ?? null,
        },
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (tx.customer.update as any)({
        where: { id: c.id },
        data: {
          lifetimeSale: newLifetimeSale,
          lifetimePoints: newLifetimePoints,
          totalPoints: newTotalPoints,
          tierId: newTier.id,
          lastVisitDate: params.transactionDate,
          name: customerName || c.name,
          ...(params.region ? { region: params.region } : {}),
          ...(params.store ? { store: params.store } : {}),
        },
      });

      await this.segmentationService.updateCustomerSegment(
        c.id,
        tx as unknown as Prisma.TransactionClient,
      );

      if (params.items && params.items.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (tx as any).transactionItem.createMany({
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          data: params.items.map((item: any) => ({
            transactionId: returnTx.id,
            sku: item.sku ?? null,
            description: item.description ?? null,
            qty: item.qty ?? 0,
            unitPrice: item.unit_price ?? 0,
            itemDiscount: item.item_discount ?? null,
            totalPrice: item.total_price ?? 0,
            taxAmount: item.tax_amount ?? null,
            grossAmount: item.gross_amount ?? null,
            netAmount: item.net_amount ?? null,
            dcs: item.dcs ?? null,
          })),
        });
      }

      await tx.pointsLedger.create({
        data: {
          customerId: c.id,
          transactionId: returnTx.id,
          pointsChange: 0,
          runningBalance: newTotalPoints,
          reason: 'RETURN_NO_DEDUCT',
          referenceId: original?.retailproTransactionId ?? originalKey ?? retailproTransactionId,
          notes: 'Return recorded — loyalty points not deducted per policy',
        },
      });

      this.logger.log(
        {
          customerId: c.id,
          returnTxId: returnTx.id,
          originalTransactionId: original?.retailproTransactionId ?? originalKey,
          returnAmount,
          pointsToReverse,
          newTotalPoints,
          ratio,
        },
        'Return recorded without points deduction',
      );

      return {
        customer: c,
        pointsToReverse,
        pointsToRestore,
        newTotalPoints,
        newTier,
        previousTierName,
        originalTransactionId: original?.retailproTransactionId ?? originalKey,
        returnAmount,
        ratio,
      };
    });

    try {
      const waConfig = await this.prisma.whatsappConfig.findFirst({ where: { id: 1, isActive: true } });
      if (waConfig?.apiUrl && (waConfig.templateTierUpgrade || isWahaProvider(waConfig.apiProvider))) {
        const phone = formatPhoneNumber(result.customer.mobileNumber, result.customer.countryCode);
        await this.configuration.dispatchWhatsApp({
          to: phone,
          templateName: 'return',
          configuredTemplate: null,
          customerName: result.customer.name,
          vars: {
            sms_invoice: String(result.returnAmount || 0),
            return_amount: String(result.returnAmount || 0),
            points_reversed: '0',
            points_restored: '0',
            remaing_balance: String(result.newTotalPoints ?? 0),
            total_points: String(result.newTotalPoints ?? 0),
          },
          customerId: result.customer.id,
          notificationType: 'return',
        });
      }
    } catch (err) {
      this.logger.error({ err, customerId: result.customer.id }, 'Failed to send return WhatsApp');
    }

    return {
      success: true,
      pointsReversed: 0,
      pointsRestored: 0,
      newBalance: result.newTotalPoints,
      newTier: result.newTier.name,
      previousTier: result.previousTierName,
      customerId: result.customer.id,
      originalTransactionId: result.originalTransactionId,
      returnAmount: result.returnAmount,
      ratio: result.ratio,
    };
  }

  async redeemPoints(params: {
    customerId: string;
    pointsToRedeem: number;
    transactionId: string;
    store: string;
    region: string;
  }): Promise<{ success: boolean; newBalance: number }> {
    const result = await this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUniqueOrThrow({ where: { id: params.customerId } });

      if (customer.totalPoints < params.pointsToRedeem) {
        throw new BadRequestException(
          `Insufficient points: available ${customer.totalPoints}, requested ${params.pointsToRedeem}`,
        );
      }

      const newBalance = customer.totalPoints - params.pointsToRedeem;

      await tx.customer.update({
        where: { id: params.customerId },
        data: { totalPoints: newBalance },
      });

      const redeemTx = await tx.transaction.findFirst({
        where: { retailproTransactionId: params.transactionId },
        select: { id: true },
      });
      if (!redeemTx) throw new BadRequestException('Transaction not found');
      await tx.transaction.update({
        where: { id: redeemTx.id },
        data: {
          pointsRedeemed: params.pointsToRedeem,
          redemptionAmount: params.pointsToRedeem, // 1 point = 1 currency unit
        },
      });

      await tx.pointsLedger.create({
        data: {
          customerId: params.customerId,
          pointsChange: -params.pointsToRedeem,
          runningBalance: newBalance,
          reason: 'REDEEMED',
          referenceId: params.transactionId,
        },
      });

      // FIFO: consume oldest-expiring batches so the expiry job never double-deducts
      await this.consumePointsFIFO(tx, params.customerId, params.pointsToRedeem);

      this.logger.log(
        {
          customerId: params.customerId,
          pointsRedeemed: params.pointsToRedeem,
          newBalance,
        },
        'Points redeemed',
      );

      return newBalance;
    });

    return { success: true, newBalance: result };
  }

  private duplicateTransactionError(retailproTransactionId: string) {
    return new ConflictException(
      `Transaction ID "${retailproTransactionId}" already exists. Each transaction must have a unique ID.`,
    );
  }

  private isRetailProDuplicate(err: unknown): boolean {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') {
      return false;
    }
    const target = err.meta?.['target'];
    const fields = Array.isArray(target) ? target.join(',') : String(target ?? '');
    return fields.includes('retailpro_transaction_id') || fields.includes('retailproTransactionId');
  }

  private async lockAndRejectDuplicate(
    tx: Prisma.TransactionClient,
    retailproTransactionId: string,
  ): Promise<void> {
    const lockKey = `${requireTenantId()}:${retailproTransactionId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
    const existing = await tx.transaction.findFirst({
      where: { retailproTransactionId },
      select: { id: true },
    });
    if (existing) {
      this.logger.warn({ transaction_id: retailproTransactionId }, 'Duplicate transaction_id rejected');
      throw this.duplicateTransactionError(retailproTransactionId);
    }
  }

  private async runLockedTransaction<T>(
    retailproTransactionId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.lockAndRejectDuplicate(tx, retailproTransactionId);
          return fn(tx);
        },
        { maxWait: 10_000, timeout: 20_000 },
      );
    } catch (err) {
      if (this.isRetailProDuplicate(err)) {
        this.logger.warn({ transaction_id: retailproTransactionId }, 'Duplicate transaction_id rejected by unique constraint');
        throw this.duplicateTransactionError(retailproTransactionId);
      }
      throw err;
    }
  }

  /**
   * FIFO expiry batch consumption.
   * When a customer redeems points, reduce pointsRemaining on the oldest-expiring
   * active batches first. This ensures the nightly expiry job only ever deducts
   * points that have NOT already been spent.
   *
   * Must be called inside an active Prisma $transaction.
   */
  private async consumePointsFIFO(
    tx: Parameters<Parameters<typeof this.prisma.$transaction>[0]>[0],
    customerId: string,
    pointsToConsume: number,
  ): Promise<void> {
    if (pointsToConsume <= 0) return;

    // Fetch active batches with remaining points, oldest expiry date first
    const batches = await tx.pointsExpiry.findMany({
      where: {
        customerId,
        isExpired: false,
        pointsRemaining: { gt: 0 },
      },
      orderBy: { expiryDate: 'asc' },
    });

    let remaining = pointsToConsume;

    for (const batch of batches) {
      if (remaining <= 0) break;

      const consume = Math.min(batch.pointsRemaining, remaining);

      await tx.pointsExpiry.update({
        where: { id: batch.id },
        data: { pointsRemaining: { decrement: consume } },
      });

      remaining -= consume;
    }

    // If remaining > 0 after consuming all batches it means something is
    // inconsistent (should not happen since balance is validated before redeem)
    if (remaining > 0) {
      this.logger.warn(
        { customerId, pointsToConsume, unaccounted: remaining },
        'FIFO consumption: could not fully account for redeemed points across expiry batches',
      );
    }
  }

  private async getDefaultTier(tx: typeof this.prisma): Promise<LoyaltyTier> {
    // Use lowest tier by spend threshold (spendFrom = 0)
    const tier = await tx.loyaltyTier.findFirst({ orderBy: { spendFrom: 'asc' } });
    if (!tier) throw new Error('No loyalty tiers configured — add tiers in Configuration');
    return tier;
  }

  private async determineTier(
    tx: typeof this.prisma,
    lifetimeSale: number,
  ): Promise<LoyaltyTier> {
    const tier = await tx.loyaltyTier.findFirst({
      where: {
        spendFrom: { lte: lifetimeSale },
        OR: [{ spendTo: null }, { spendTo: { gte: lifetimeSale } }],
      },
      orderBy: { spendFrom: 'desc' },
    });
    if (!tier) return this.getDefaultTier(tx);
    return tier;
  }

  /** Format money for email / WhatsApp (Prisma Decimal-safe). */
  private money(value: unknown, fallback = 0): string {
    const n = Number(value);
    const v = Number.isFinite(n) ? n : fallback;
    return v.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /** Purchase amount for messages — POS total can be 0 after full points redeem. */
  private resolveDisplayAmount(tx: {
    grossAmount?: unknown;
    saleAmount?: unknown;
    taxAmount?: unknown;
    totalDiscount?: unknown;
    pointsRedeemed?: unknown;
    redemptionAmount?: unknown;
  }): number {
    const gross = Number(tx.grossAmount);
    if (Number.isFinite(gross) && gross > 0) return gross;
    const sale = Number(tx.saleAmount);
    if (Number.isFinite(sale) && sale > 0) return sale;
    const redeem = Number(tx.redemptionAmount ?? tx.pointsRedeemed ?? 0) || 0;
    const paid = Math.max(0, Number.isFinite(sale) ? sale : 0);
    if (redeem > 0) return paid + redeem; // 1 point = 1 PKR
    const discount = Number(tx.totalDiscount) || 0;
    if (discount > 0 && paid >= 0) return paid + discount;
    return 0;
  }

  /** Shared transaction notification vars (email + WhatsApp). */
  private buildTransactionNotifyVars(result: {
    customer: Customer;
    transaction: {
      retailproTransactionId?: string | null;
      receiptNo?: string | null;
      grossAmount?: unknown;
      saleAmount?: unknown;
      taxAmount?: unknown;
      totalDiscount?: unknown;
      pointsRedeemed?: unknown;
      redemptionAmount?: unknown;
    };
    pointsEarned: number | null;
    redeemPoints: number | null;
    newTotalPoints: number | null;
    newTier: { name: string };
  }) {
    const c = result.customer;
    const tx = result.transaction;
    const txId = tx.retailproTransactionId ?? tx.receiptNo ?? '';
    const amount = this.resolveDisplayAmount(tx);
    const surveyUrl = buildSurveyUrl(resolveWebBaseUrl(), requireTenantId(), c.retailproId ?? '', txId);
    return {
      sms_invoice: this.money(amount),
      sms_no: tx.receiptNo || tx.retailproTransactionId || 'N/A',
      tax_amount: this.money(tx.taxAmount ?? 0),
      discount_amount: this.money(tx.totalDiscount ?? 0),
      net_amount: this.money(tx.saleAmount ?? amount),
      points_earned: String(result.pointsEarned ?? 0),
      points_redeemed: String(result.redeemPoints ?? 0),
      total_points: String(result.newTotalPoints ?? 0),
      remaing_balance: String(result.newTotalPoints ?? 0),
      tier: result.newTier.name,
      survey_url: surveyUrl,
    };
  }

  /** Transaction / tier-upgrade emails (queued jobs; independent of WhatsApp). */
  private async notifyCustomerEmails(
    result: {
      customer: Customer;
      transaction: {
        retailproTransactionId?: string | null;
        receiptNo?: string | null;
        grossAmount?: unknown;
        saleAmount?: unknown;
        taxAmount?: unknown;
        totalDiscount?: unknown;
        pointsRedeemed?: unknown;
        redemptionAmount?: unknown;
      };
      pointsEarned: number | null;
      redeemPoints: number | null;
      newTotalPoints: number | null;
      newTier: { name: string };
    },
    tierUpgraded: boolean,
  ) {
    const c = result.customer;
    await this.configuration.dispatchCustomerEmail({
      customerId: c.id,
      email: c.email,
      customerName: c.name,
      kind: 'transaction',
      vars: this.buildTransactionNotifyVars(result),
    });

    if (tierUpgraded) {
      await this.configuration.dispatchCustomerEmail({
        customerId: c.id,
        email: c.email,
        customerName: c.name,
        kind: 'tier_upgrade',
        tier: result.newTier.name,
      });
    }
  }

  private async enqueueTierUpgradeNotification(
    customer: Customer,
    newTierName: string,
  ) {
    const config = await this.prisma.whatsappConfig.findFirst({ where: { id: 1, isActive: true } });
    if (!config?.apiUrl || (!config.templateTierUpgrade && !isWahaProvider(config.apiProvider))) return;

    const phone = formatPhoneNumber(customer.mobileNumber, customer.countryCode);
    // Use a distinct type so WAHA default text is the upgrade message, not the transaction template body.
    await this.configuration.dispatchWhatsApp({
      to: phone,
      templateName: 'tier_upgrade',
      configuredTemplate: null,
      customerName: customer.name,
      vars: {
        tier: newTierName,
      },
      customerId: customer.id,
      notificationType: 'tier_upgrade',
    });
  }
}
