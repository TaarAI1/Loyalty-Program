import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

export interface SegmentFilters {
  minSpend?: number;
  maxSpend?: number;
  tierId?: number;
  recency?: string; // '<30' | '30-90' | '90-180' | '180+'
  minVisits?: number;
  maxVisits?: number;
  minPoints?: number;
  maxPoints?: number;
  store?: string;
  region?: string;
  enrolledAfter?: string;
  enrolledBefore?: string;
  isActive?: boolean;
  status?: string;
  neverRedeemed?: boolean;
  /** Date range (YYYY-MM-DD or ISO) for transactions: customers must have a sale in range; discount metrics use this range */
  txFrom?: string;
  txTo?: string;
  /** Total discount value (sum of sales discount in range) */
  minDiscountValue?: number;
  maxDiscountValue?: number;
  /** Discount % = discount / (sale + discount) × 100 */
  minDiscountPct?: number;
  maxDiscountPct?: number;
  /** max = heaviest discount users, min = lightest (zero-discount customers excluded) */
  discountRank?: 'max' | 'min';
  discountTopN?: number;
  page?: number;
  pageSize?: number;
}

const BIZ_TZ_OFFSET = '+05:00'; // Asia/Karachi

function parseRangeStart(v?: string): Date | undefined {
  if (!v) return undefined;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00.000${BIZ_TZ_OFFSET}`) : new Date(v);
  return isNaN(d.getTime()) ? undefined : d;
}

function parseRangeEnd(v?: string): Date | undefined {
  if (!v) return undefined;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T23:59:59.999${BIZ_TZ_OFFSET}`) : new Date(v);
  return isNaN(d.getTime()) ? undefined : d;
}

function discountPct(discount: number, sale: number): number {
  const base = sale + discount;
  return base > 0 ? (discount / base) * 100 : 0;
}

function inclusiveCalendarDays(from: Date, to: Date, timeZone = 'Asia/Karachi'): number {
  const dayKey = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  const toUtcMidnight = (key: string) => {
    const [y, m, day] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, day);
  };
  const start = toUtcMidnight(dayKey(from));
  const end = toUtcMidnight(dayKey(to));
  if (end < start) return 0;
  return Math.floor((end - start) / 86400000) + 1;
}

@Injectable()
export class SegmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async getCustomers(filters: SegmentFilters) {
    const {
      minSpend, maxSpend,
      tierId,
      recency,
      minVisits, maxVisits,
      minPoints, maxPoints,
      store, region,
      enrolledAfter, enrolledBefore,
      isActive,
      status,
      neverRedeemed,
      txFrom, txTo,
      minDiscountValue, maxDiscountValue,
      minDiscountPct, maxDiscountPct,
      discountRank,
      discountTopN = 10,
      page = 1,
      pageSize = 50,
    } = filters;

    const txStart = parseRangeStart(txFrom);
    const txEnd = parseRangeEnd(txTo);
    const hasTxRange = !!(txStart || txEnd);
    const txDateWhere = hasTxRange
      ? { transactionDate: { ...(txStart && { gte: txStart }), ...(txEnd && { lte: txEnd }) } }
      : {};
    // Discount metrics only count completed sales (returns excluded)
    const discountTxWhere: Prisma.TransactionWhereInput = {
      status: 'completed',
      transactionType: 'sale',
      ...txDateWhere,
    };
    const hasDiscountFilter =
      minDiscountValue !== undefined ||
      maxDiscountValue !== undefined ||
      minDiscountPct !== undefined ||
      maxDiscountPct !== undefined ||
      !!discountRank;

    const now = new Date();
    const recencyWhere: Prisma.CustomerWhereInput = {};
    if (recency) {
      if (recency === '<30') {
        recencyWhere.lastVisitDate = { gte: new Date(now.getTime() - 30 * 86400000) };
      } else if (recency === '30-90') {
        recencyWhere.lastVisitDate = {
          gte: new Date(now.getTime() - 90 * 86400000),
          lt: new Date(now.getTime() - 30 * 86400000),
        };
      } else if (recency === '90-180') {
        recencyWhere.lastVisitDate = {
          gte: new Date(now.getTime() - 180 * 86400000),
          lt: new Date(now.getTime() - 90 * 86400000),
        };
      } else if (recency === '180+') {
        recencyWhere.lastVisitDate = { lt: new Date(now.getTime() - 180 * 86400000) };
      }
    }

    const where: Prisma.CustomerWhereInput = {
      ...(tierId && { tierId }),
      ...(store && { store }),
      ...(region && { region }),
      ...(isActive !== undefined && { isActive }),
      ...(status && { status }),
      ...(minSpend !== undefined || maxSpend !== undefined
        ? { lifetimeSale: { ...(minSpend !== undefined && { gte: minSpend }), ...(maxSpend !== undefined && { lte: maxSpend }) } }
        : {}),
      ...(minPoints !== undefined || maxPoints !== undefined
        ? { totalPoints: { ...(minPoints !== undefined && { gte: minPoints }), ...(maxPoints !== undefined && { lte: maxPoints }) } }
        : {}),
      ...(enrolledAfter || enrolledBefore
        ? {
            createdAt: {
              ...(enrolledAfter && { gte: new Date(enrolledAfter) }),
              ...(enrolledBefore && { lte: new Date(enrolledBefore) }),
            },
          }
        : {}),
      ...recencyWhere,
      ...(neverRedeemed && {
        transactions: { none: { pointsRedeemed: { gt: 0 } } },
      }),
      // Date range → customer must have at least one completed sale in range
      ...(hasTxRange && {
        AND: [{ transactions: { some: discountTxWhere } }],
      }),
    };

    const skip = (page - 1) * pageSize;

    // ── Discount filters / ranking (aggregate per customer, then page) ───────
    let discountOrderedIds: string[] | null = null;
    let discountMetrics = new Map<string, { value: number; pct: number }>();

    const loadDiscountMetrics = async (ids: string[]) => {
      const out = new Map<string, { value: number; pct: number }>();
      if (!ids.length) return out;
      const rows = await this.prisma.transaction.groupBy({
        by: ['customerId'],
        where: { customerId: { in: ids }, ...discountTxWhere },
        _sum: { totalDiscount: true, saleAmount: true },
      });
      for (const r of rows) {
        const value = Number(r._sum.totalDiscount ?? 0);
        const sale = Number(r._sum.saleAmount ?? 0);
        out.set(r.customerId, { value, pct: discountPct(value, sale) });
      }
      return out;
    };

    if (hasDiscountFilter) {
      const candidates = await this.prisma.customer.findMany({ where, select: { id: true } });
      const metrics = await loadDiscountMetrics(candidates.map((c) => c.id));
      discountMetrics = metrics;

      let rows = [...metrics.entries()].map(([id, m]) => ({ id, ...m }));
      rows = rows.filter((r) => {
        // Discount segments never include customers who used no discount (min excludes zero)
        if (r.value <= 0) return false;
        if (minDiscountValue !== undefined && r.value < minDiscountValue) return false;
        if (maxDiscountValue !== undefined && r.value > maxDiscountValue) return false;
        if (minDiscountPct !== undefined && r.pct < minDiscountPct) return false;
        if (maxDiscountPct !== undefined && r.pct > maxDiscountPct) return false;
        return true;
      });

      if (discountRank === 'min') rows.sort((a, b) => a.value - b.value);
      else rows.sort((a, b) => b.value - a.value);

      if (discountRank) rows = rows.slice(0, Math.max(1, discountTopN));
      discountOrderedIds = rows.map((r) => r.id);
    }

    const pageIds = discountOrderedIds ? discountOrderedIds.slice(skip, skip + pageSize) : null;
    const customerWhere: Prisma.CustomerWhereInput = discountOrderedIds
      ? { id: { in: pageIds! } }
      : where;

    const [customersRaw, totalRaw] = await Promise.all([
      this.prisma.customer.findMany({
        where: customerWhere,
        ...(discountOrderedIds ? {} : { skip, take: pageSize }),
        orderBy: { lifetimeSale: 'desc' },
        select: {
          id: true,
          retailproId: true,
          name: true,
          email: true,
          mobileNumber: true,
          countryCode: true,
          isActive: true,
          status: true,
          segment: true,
          lifetimeSale: true,
          totalPoints: true,
          lastVisitDate: true,
          store: true,
          createdAt: true,
          tier: { select: { name: true } },
          _count: {
            select: {
              transactions: { where: { status: 'completed' } },
            },
          },
        },
      }),
      discountOrderedIds ? Promise.resolve(discountOrderedIds.length) : this.prisma.customer.count({ where }),
    ]);
    const total = totalRaw;

    // Keep discount ranking order (max → highest first, min → lowest first)
    let customers = customersRaw;
    if (pageIds) {
      const order = new Map(pageIds.map((id, i) => [id, i]));
      customers = [...customersRaw].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    }

    // Filter by visit count after fetching (Prisma doesn't support _count in where directly)
    const filtered =
      minVisits !== undefined || maxVisits !== undefined
        ? customers.filter((c) => {
            const count = c._count.transactions;
            if (minVisits !== undefined && count < minVisits) return false;
            if (maxVisits !== undefined && count > maxVisits) return false;
            return true;
          })
        : customers;

    // Batch fetch total points redeemed per customer (single query for the page)
    const customerIds = filtered.map((c) => c.id);
    const redemptions = customerIds.length
      ? await this.prisma.transaction.groupBy({
          by: ['customerId'],
          where: { customerId: { in: customerIds } },
          _sum: { pointsRedeemed: true },
        })
      : [];
    const redemptionMap: Record<string, number> = Object.fromEntries(
      redemptions.map((r) => [r.customerId, r._sum.pointsRedeemed ?? 0]),
    );

    // Discount metrics for displayed rows (same date range; sales only)
    if (!hasDiscountFilter) {
      discountMetrics = await loadDiscountMetrics(customerIds);
    }

    const data = filtered.map((c) => ({
      discountTotal: discountMetrics.get(c.id)?.value ?? 0,
      discountPct: Number((discountMetrics.get(c.id)?.pct ?? 0).toFixed(2)),
      id: c.id,
      retailproId: c.retailproId,
      name: c.name,
      email: c.email,
      mobileNumber: c.mobileNumber,
      countryCode: c.countryCode,
      isActive: c.isActive,
      status: c.status,
      tier: c.tier?.name ?? null,
      totalPoints: c.totalPoints,
      lastVisitDate: c.lastVisitDate,
      lifetimeSale: c.lifetimeSale,
      transactionCount: c._count.transactions,
      store: c.store,
      createdAt: c.createdAt,
      // ── New strategic columns ──────────────────────────────────────────────
      segment: c.segment ?? 'new',
      avgTransactionValue:
        c._count.transactions > 0
          ? Number(c.lifetimeSale) / c._count.transactions
          : 0,
      totalPointsRedeemed: redemptionMap[c.id] ?? 0,
      tenureDays: c.lastVisitDate
        ? inclusiveCalendarDays(new Date(c.createdAt), new Date(c.lastVisitDate))
        : 0,
    }));

    return { data, total, page, pageSize };
  }
}
