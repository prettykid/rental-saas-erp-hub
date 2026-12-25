import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { ERP_ADAPTER, type Envelope, type ErpAdapter } from './erp-adapter.js';
import {
  IngestError,
  STANDARD_CODES,
  type CanonicalProduct,
  type CanonicalTransaction,
  type MappingKind,
  type RecordType,
} from './model.js';
import { validate } from './validate.js';

type Tx = Prisma.TransactionClient;

@Injectable()
export class InboundService {
  private readonly logger = new Logger(InboundService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ERP_ADAPTER) private readonly adapter: ErpAdapter,
  ) {}

  /** 原本と全件を1回の書き込みで保存する。途中で失敗した場合は何も残らない。 */
  async receive(source: string, rawBody: string, type: RecordType, envelopes: Envelope[]) {
    const batch = await this.prisma.inboundBatch.create({
      data: {
        source,
        rawBody,
        records: {
          create: envelopes.map((e) => ({
            type,
            externalId: e.externalId,
            sourceUpdatedAt: e.sourceUpdatedAt,
            raw: e.raw as Prisma.InputJsonObject,
          })),
        },
      },
    });
    return { batchId: batch.id, accepted: envelopes.length };
  }

  /** 未処理の受信データを、届いた順に1件ずつ処理する。処理した件数を返す。 */
  async processPending(): Promise<number> {
    let count = 0;
    for (;;) {
      const next = await this.prisma.inboundRecord.findFirst({ where: { status: 'received' }, orderBy: { id: 'asc' } });
      if (!next) return count;
      await this.process(next.id);
      count++;
    }
  }

  private async process(id: number) {
    const record = await this.prisma.inboundRecord.findUniqueOrThrow({ where: { id } });
    try {
      const canonical = this.adapter.toCanonical(record.type as RecordType, record.raw);
      validate(canonical);
      const contentHash = createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
      // 反映と状態の更新は、同じトランザクションで行う
      await this.prisma.$transaction(async (tx) => {
        if (canonical.type === 'product') await this.applyProduct(tx, canonical, record);
        else await this.applyTransaction(tx, canonical, record);
        await tx.inboundRecord.update({
          where: { id },
          data: { status: 'applied', contentHash, processedAt: new Date() },
        });
      });
    } catch (error) {
      const known = error instanceof IngestError;
      if (!known) this.logger.error(`受信データ ${id} の処理に失敗しました`, error);
      await this.prisma.inboundRecord.update({
        where: { id },
        data: {
          status: 'failed',
          errorCode: known ? error.code : 'INTERNAL_ERROR',
          errorDetail: known ? error.message : '内部エラーが発生しました',
          processedAt: new Date(),
        },
      });
    }
  }

  private async standardCode(tx: Tx, kind: MappingKind, sourceCode: string): Promise<string> {
    const mapping = await tx.codeMapping.findUnique({ where: { kind_sourceCode: { kind, sourceCode } } });
    if (!mapping || !(STANDARD_CODES[kind] as readonly string[]).includes(mapping.standardCode)) {
      const label = { category: 'カテゴリー', unit: '単位', status: '取引の状態' }[kind];
      throw new IngestError('UNKNOWN_CODE', `${label}のコード「${sourceCode}」の対応がありません`);
    }
    return mapping.standardCode;
  }

  private async applyProduct(tx: Tx, p: CanonicalProduct, record: { id: number; sourceUpdatedAt: Date }) {
    const data = {
      name: p.name,
      category: await this.standardCode(tx, 'category', p.categoryCode),
      unit: await this.standardCode(tx, 'unit', p.unitCode),
      dailyRate: p.dailyRate,
      active: p.active,
      sourceUpdatedAt: record.sourceUpdatedAt,
      recordId: record.id,
    };
    await tx.product.upsert({ where: { externalId: p.externalId }, create: { externalId: p.externalId, ...data }, update: data });
  }

  private async applyTransaction(tx: Tx, t: CanonicalTransaction, record: { id: number; sourceUpdatedAt: Date }) {
    const products = await tx.product.findMany({
      where: { externalId: { in: t.lines.map((l) => l.productExternalId) } },
      select: { id: true, externalId: true },
    });
    const ids = new Map(products.map((p) => [p.externalId, p.id]));
    const lines = t.lines.map((l) => {
      const productId = ids.get(l.productExternalId);
      if (productId === undefined) {
        throw new IngestError('PRODUCT_NOT_FOUND', `商品「${l.productExternalId}」がありません`);
      }
      return { lineNo: l.lineNo, productId, quantity: l.quantity, unitPrice: l.unitPrice };
    });
    const data = {
      customerCode: t.customerCode,
      customerName: t.customerName,
      status: await this.standardCode(tx, 'status', t.statusCode),
      startDate: new Date(`${t.startDate}T00:00:00Z`),
      endDate: new Date(`${t.endDate}T00:00:00Z`),
      sourceUpdatedAt: record.sourceUpdatedAt,
      recordId: record.id,
    };
    const saved = await tx.transaction.upsert({
      where: { externalId: t.externalId },
      create: { externalId: t.externalId, ...data },
      update: data,
    });
    await tx.transactionLine.deleteMany({ where: { transactionId: saved.id } });
    await tx.transactionLine.createMany({ data: lines.map((l) => ({ ...l, transactionId: saved.id })) });
  }
}
