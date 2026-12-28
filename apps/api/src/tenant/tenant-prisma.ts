import { Prisma } from '@prisma/client';
import { getTenantStore } from './tenant-context';

const UNSCOPED_MODELS = new Set(['Tenant', 'TenantApiKey']);

const CONFIG_MODELS = new Set(['WhatsappConfig', 'SmsConfig', 'EmailConfig', 'OracleConfig']);

const READ_ACTIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
]);

const WRITE_WHERE_ACTIONS = new Set(['updateMany', 'deleteMany']);

function modelHasTenant(model?: string): boolean {
  return !!model && !UNSCOPED_MODELS.has(model);
}

function injectWhere(where: Record<string, unknown> | undefined, tenantId: string, model: string) {
  const next = { ...(where ?? {}) };
  if (CONFIG_MODELS.has(model) && next['id'] === 1) {
    delete next['id'];
  }
  if (next['tenantId'] === undefined) {
    next['tenantId'] = tenantId;
  }
  return next;
}

function injectData(data: unknown, tenantId: string): unknown {
  if (!data) return { tenantId };
  if (Array.isArray(data)) {
    return data.map((row) => injectData(row, tenantId));
  }
  if (typeof data === 'object') {
    const row = { ...(data as Record<string, unknown>) };
    if (row['tenantId'] === undefined) row['tenantId'] = tenantId;
    if (row['id'] === 1) delete row['id'];
    for (const key of ['create', 'createMany', 'connectOrCreate', 'upsert']) {
      if (row[key] !== undefined) row[key] = injectNested(row[key], tenantId);
    }
    return row;
  }
  return data;
}

function injectNested(value: unknown, tenantId: string): unknown {
  if (!value) return value;
  if (Array.isArray(value)) return value.map((item) => injectNested(item, tenantId));
  if (typeof value !== 'object') return value;
  const row = { ...(value as Record<string, unknown>) };
  if (row['data'] !== undefined) {
    row['data'] = injectData(row['data'], tenantId);
    if (row['create'] !== undefined) row['create'] = injectData(row['create'], tenantId);
    if (row['update'] !== undefined) row['update'] = injectNested(row['update'], tenantId);
    return row;
  }
  return injectData(row, tenantId);
}

export function applyTenantMiddleware(prisma: {
  $use: (middleware: Prisma.Middleware) => void;
}): void {
  prisma.$use(async (params, next) => {
    const model = params.model;
    if (!modelHasTenant(model) || !params.action) {
      return next(params);
    }

    const store = getTenantStore();
    if (store?.bypass) {
      return next(params);
    }

    const tenantId = store?.tenantId ?? null;
    if (!tenantId) {
      throw new Error(`Tenant context missing for ${model}.${params.action}`);
    }

    params.args = params.args ?? {};

    if (params.action === 'findUnique' || params.action === 'findUniqueOrThrow') {
      params.action = params.action === 'findUnique' ? 'findFirst' : 'findFirstOrThrow';
      params.args.where = injectWhere(params.args.where, tenantId, model!);
      return next(params);
    }

    if (READ_ACTIONS.has(params.action) || WRITE_WHERE_ACTIONS.has(params.action)) {
      params.args.where = injectWhere(params.args.where, tenantId, model!);
      return next(params);
    }

    if (params.action === 'create') {
      params.args.data = injectData(params.args.data, tenantId);
      return next(params);
    }

    if (params.action === 'createMany') {
      params.args.data = injectData(params.args.data, tenantId);
      return next(params);
    }

    if (params.action === 'upsert') {
      if (CONFIG_MODELS.has(model!) && params.args.where?.id === 1) {
        params.args.where = { tenantId };
      } else {
        params.args.where = injectWhere(params.args.where, tenantId, model!);
      }
      params.args.create = injectData(params.args.create, tenantId);
      params.args.update = params.args.update ?? {};
      return next(params);
    }

    if (params.action === 'update' || params.action === 'delete') {
      const where = params.args.where ?? {};
      const existing = await next({
        ...params,
        action: 'findFirst',
        args: { where: injectWhere(where, tenantId, model!), select: { id: true } },
      });
      if (!existing) {
        throw new Prisma.PrismaClientKnownRequestError('Record not found for this tenant', {
          code: 'P2025',
          clientVersion: Prisma.prismaVersion.client,
        });
      }
      return next(params);
    }

    return next(params);
  });
}
