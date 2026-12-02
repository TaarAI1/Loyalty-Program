import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ConfigurationService } from '../configuration/configuration.service';
import {
  calculatePoints,
  calculateReturnPointsAllocation,
  formatPhoneNumber,
  isWahaProvider,
  resolveWebBaseUrl,
  TransactionItemDto,
} from '@loyalty/shared';
import { LoyaltyTier, Customer, Prisma } from '@prisma/client';
import { SegmentationService } from '../segmentation/segmentation.service';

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

    const result = await this.prisma.$transaction(async (tx) => {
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

    // Registration WhatsApp for brand-new customers (WAHA sync / WATI queue)
    if (result.isNewCustomer) {
      try {
        const waConfig = await this.prisma.whatsappConfig.findFirst({ where: { id: 1, isActive: true } });
        if (waConfig?.apiUrl && (waConfig.templatePointsEarned || isWahaProvider(waConfig.apiProvider))) {
          const phone = formatPhoneNumber(result.customer.mobileNumber, result.customer.countryCode);
          const dispatch = await this.configuration.dispatchWhatsApp({
            to: phone,
            templateName: waConfig.templatePointsEarned || 'registration',
            // Welcome body only — OTP/redemption text in this field is ignored by buildWahaText
            configuredTemplate: waConfig.templatePointsEarned,
            customerName: result.customer.name,
            vars: {
              order_no_1:        waConfig.regVarOrderNo1    ?? '',
              dispatched_order1: waConfig.regVarDispatched1 ?? '',
            },
            customerId: result.customer.id,
            notificationType: 'registration',
          });
          this.logger.log(
            { customerId: result.customer.id, phone, mode: dispatch.mode },
            'Registration WhatsApp dispatched',
          );
        }
      } catch (err) {
        this.logger.error({ err, customerId: result.customer.id }, 'Failed to send registration WhatsApp');
      }
    }

    // Post-transaction WhatsApp (includes points earned) — WAHA sync like OTP so Retail Pro
    // does not depend on the worker/Redis queue for delivery.
    try {
      const waConfig = await this.prisma.whatsappConfig.findFirst({ where: { id: 1, isActive: true } });
      if (waConfig?.apiUrl && (waConfig.templateTierUpgrade || isWahaProvider(waConfig.apiProvider))) {
        const phone = formatPhoneNumber(result.customer.mobileNumber, result.customer.countryCode);
        const webBaseUrl = resolveWebBaseUrl();
        const txId = result.transaction.retailproTransactionId ?? result.transaction.receiptNo ?? '';
        const surveyUrl  = `${webBaseUrl}/survey?retailpro_id=${encodeURIComponent(result.customer.retailproId ?? '')}&transaction_id=${encodeURIComponent(txId)}`;
        const dispatch = await this.configuration.dispatchWhatsApp({
          to: phone,
          templateName: waConfig.templateTierUpgrade || 'transaction',
          configuredTemplate: waConfig.templateTierUpgrade,
          customerName: result.customer.name,
          vars: {
            // Prefer gross (incl. tax) for WhatsApp purchase amount; fall back to sale/net
            sms_invoice:     String(
              result.transaction.grossAmount ??
              result.transaction.saleAmount ??
              0,
            ),
            sms_no:          result.transaction.receiptNo           || result.transaction.retailproTransactionId || 'N/A',
            points_earned:   String(result.pointsEarned            ?? 0),
            points_redeemed: String(result.redeemPoints            ?? 0),
            remaing_balance: String(result.newTotalPoints          ?? 0),
            total_points:    String(result.newTotalPoints          ?? 0),
            tier:            result.newTier.name,
            survey_url:      surveyUrl,
          },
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
   * Process a return (full or partial):
   * - Reverse earned points pro-rata against the original sale
   * - Restore redeemed points pro-rata if the original sale used points
   * - Cap so cumulative reverses never exceed original earn/redeem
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

    const result = await this.prisma.$transaction(async (tx) => {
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

      if (!customer) {
        throw new BadRequestException(
          `Customer not found for return (mobile ${customerMobile}). Cannot reverse points without a loyalty account.`,
        );
      }
      if (customer.status === 'blocked') {
        throw new BadRequestException(
          `Customer ${customer.name} (${customer.mobileNumber}) is blocked. Returns cannot be posted.`,
        );
      }

      const c = customer;
      const previousTierName = c.tier?.name ?? null;

      // Prefer explicit original id; fall back to receipt_no / text hints not used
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
          // Allow lookup without type filter for rows created before migration
          original = await (tx.transaction.findFirst as any)({
            where: { retailproTransactionId: originalKey, customerId: c.id },
          });
        }
      }

      let pointsToReverse = 0;
      let pointsToRestore = 0;
      let ratio = 0;

      if (original) {
        const originalSale = Number(original.grossAmount ?? original.saleAmount ?? 0);
        const alloc = calculateReturnPointsAllocation({
          originalSaleAmount: originalSale,
          originalPointsEarned: original.pointsEarned ?? 0,
          originalPointsRedeemed: original.pointsRedeemed ?? 0,
          alreadyReversedEarned: original.pointsReversed ?? 0,
          alreadyRestoredRedeemed: original.redeemPointsRestored ?? 0,
          returnAmount,
        });
        pointsToReverse = alloc.pointsToReverse;
        pointsToRestore = alloc.pointsToRestore;
        ratio = alloc.ratio;
      } else {
        // Fallback when Retail Pro did not send / we cannot find original sale:
        // reverse points as if this return amount were earned at current tier %.
        const rewardPct = Number(c.tier?.rewardPercentage ?? 0);
        pointsToReverse = rewardPct > 0 ? calculatePoints(returnAmount, rewardPct) : 0;
        pointsToRestore = 0;
        ratio = 1;
        this.logger.warn(
          {
            retailproTransactionId,
            originalTransactionId: originalKey,
            customerId: c.id,
            pointsToReverse,
          },
          'Return without matching original sale — using tier% fallback reverse',
        );
      }

      if (returnAmount <= 0 && pointsToReverse <= 0 && pointsToRestore <= 0) {
        throw new BadRequestException('Return amount must be greater than zero.');
      }

      // Clamp reverse to available balance (customer may have spent points already)
      if (pointsToReverse > c.totalPoints) {
        this.logger.warn(
          {
            customerId: c.id,
            requestedReverse: pointsToReverse,
            available: c.totalPoints,
            shortfall: pointsToReverse - c.totalPoints,
          },
          'Return reverse exceeds balance — clamping',
        );
        pointsToReverse = c.totalPoints;
      }
      const newTotalPoints = Math.max(0, c.totalPoints - pointsToReverse + pointsToRestore);

      const newLifetimeSale = Math.max(
        0,
        Number(c.lifetimeSale) - returnAmount,
      );
      // lifetimePoints: reduce by reversed earn (never below 0)
      const newLifetimePoints = Math.max(0, c.lifetimePoints - pointsToReverse);

      const newTier = await this.determineTier(tx as typeof this.prisma, newLifetimeSale);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const returnTx = await (tx.transaction.create as any)({
        data: {
          retailproTransactionId,
          customerId: c.id,
          transactionDate: params.transactionDate,
          saleAmount: returnAmount,
          pointsEarned: -pointsToReverse,
          pointsRedeemed: -pointsToRestore, // negative = restored on return row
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

      let running = c.totalPoints;
      if (pointsToReverse > 0) {
        running = Math.max(0, running - pointsToReverse);
        await tx.pointsLedger.create({
          data: {
            customerId: c.id,
            transactionId: returnTx.id,
            pointsChange: -pointsToReverse,
            runningBalance: running,
            reason: 'RETURN',
            referenceId: original?.retailproTransactionId ?? originalKey ?? retailproTransactionId,
            notes: `Return reverse (${Math.round(ratio * 100)}% of original sale)`,
          },
        });
        await this.consumePointsFIFO(tx, c.id, pointsToReverse);
      }

      if (pointsToRestore > 0) {
        running = running + pointsToRestore;
        await tx.pointsLedger.create({
          data: {
            customerId: c.id,
            transactionId: returnTx.id,
            pointsChange: pointsToRestore,
            runningBalance: running,
            reason: 'RETURN_REDEEM_RESTORE',
            referenceId: original?.retailproTransactionId ?? originalKey ?? retailproTransactionId,
            notes: 'Restored points that were redeemed on the original sale',
          },
        });
        // Put restored points into a short expiry window batch so they remain spendable
        const emailCfg = await tx.emailConfig.findFirst({ where: { id: 1 } });
        const windowValue = emailCfg?.expiryWindowValue ?? 365;
        const windowUnit = emailCfg?.expiryWindowUnit ?? 'days';
        const msMap: Record<string, number> = {
          minutes: 60 * 1000,
          hours: 60 * 60 * 1000,
          days: 24 * 60 * 60 * 1000,
        };
        const today = new Date();
        const expiryDate = new Date(
          today.getTime() + windowValue * (msMap[windowUnit] ?? msMap['days']),
        );
        await tx.pointsExpiry.create({
          data: {
            customerId: c.id,
            pointsAmount: pointsToRestore,
            pointsRemaining: pointsToRestore,
            earningDate: today,
            expiryDate,
          },
        });
      }

      if (original) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (tx.transaction.update as any)({
          where: { id: original.id },
          data: {
            pointsReversed: (original.pointsReversed ?? 0) + pointsToReverse,
            redeemPointsRestored: (original.redeemPointsRestored ?? 0) + pointsToRestore,
          },
        });
      }

      this.logger.log(
        {
          customerId: c.id,
          returnTxId: returnTx.id,
          originalTransactionId: original?.retailproTransactionId ?? originalKey,
          returnAmount,
          pointsToReverse,
          pointsToRestore,
          newTotalPoints,
          ratio,
        },
        'Return points processed',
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

    // WhatsApp return notification (sync via WAHA like sales)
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
            points_reversed: String(result.pointsToReverse ?? 0),
            points_restored: String(result.pointsToRestore ?? 0),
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
      pointsReversed: result.pointsToReverse,
      pointsRestored: result.pointsToRestore,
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

      await tx.transaction.update({
        where: { retailproTransactionId: params.transactionId },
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
