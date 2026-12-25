import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { ERP_ADAPTER, type Envelope, type ErpAdapter } from './erp-adapter.js';
import {
  IngestError,
  STANDARD_CODES,
  type CanonicalProduct,
  type CanonicalRecord,
  type CanonicalTransaction,
  type MappingKind,
  type RecordType,
} from './model.js';
import { validate } from './validate.js';

type Tx = Prisma.TransactionClient;

// 明細の並び順の違いは、内容の違いにしない
function hash(record: CanonicalRecord): string {
  const normalized =
    record.type === 'transaction' ? { ...record, lines: [...record.lines].sort((a, b) => a.lineNo - b.lineNo) } : record;
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

@Injectable()
export class InboundService {
  private readonly logger = new Logger(InboundService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ERP_ADAPTER) private readonly adapter: ErpAdapter,
  ) {}

  /** 原本と全件を1回の書き込みで保存する。途中で失敗した場合は何も残らない。 */
  async receive(source: string, rawBody: string, type: RecordType, envelopes: Envelope[], fileName?: string) {
    const batch = await this.prisma.inboundBatch.create({
      data: {
        source,
        fileName,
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

  /** 未処理の受信データを1件ずつ処理する。取引が参照できるよう商品を先に、同じ種類は届いた順にする。 */
  processPending(): Promise<number> {
    return this.exclusive(() => this.drain());
  }

  private queue: Promise<unknown> = Promise.resolve();

  /** 反映と初期化が重ならないよう、1つずつ順に実行する。 */
  exclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task, task);
    this.queue = result.catch(() => {});
    return result;
  }

  private async drain(): Promise<number> {
    let count = 0;
    for (;;) {
      const next = await this.prisma.inboundRecord.findFirst({
        where: { status: 'received' },
        orderBy: [{ type: 'asc' }, { id: 'asc' }],
      });
      if (!next) return count;
      await this.process(next.id);
      count++;
    }
  }

  private async process(id: number) {
    const record = await this.prisma.inboundRecord.findUniqueOrThrow({ where: { id } });
    try {
      const type = record.type as RecordType;
      const current = await this.appliedVersion(type, record.externalId);
      // 反映済みより古いデータは、中身に問題があっても使わないため先に判定する
      if (current && record.sourceUpdatedAt < current.sourceUpdatedAt) {
        await this.skip(id);
        return;
      }
      const canonical = this.adapter.toCanonical(type, record.raw);
      validate(canonical);
      const contentHash = hash(canonical);
      if (current && record.sourceUpdatedAt.getTime() === current.sourceUpdatedAt.getTime()) {
        const applied = await this.prisma.inboundRecord.findUnique({ where: { id: current.recordId } });
        if (applied?.contentHash === contentHash) {
          await this.skip(id, contentHash);
          return;
        }
        throw new IngestError('CONFLICT', '反映済みのデータと更新日時が同じで、内容が違います');
      }
      // 反映と状態の更新は、同じトランザクションで行う
      await this.prisma.$transaction(async (tx) => {
        if (canonical.type === 'product') await this.applyProduct(tx, canonical, record);
        else await this.applyTransaction(tx, canonical, record);
        const processedAt = new Date();
        await tx.inboundRecord.update({ where: { id }, data: { status: 'applied', contentHash, processedAt } });
        // 新しい版が反映されたので、古い版の失敗は対応が不要になる
        await tx.inboundRecord.updateMany({
          where: {
            type,
            externalId: record.externalId,
            status: 'failed',
            resolvedAt: null,
            sourceUpdatedAt: { lt: record.sourceUpdatedAt },
          },
          data: { resolvedAt: processedAt },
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

  private appliedVersion(type: RecordType, externalId: string) {
    const query = { where: { externalId }, select: { sourceUpdatedAt: true, recordId: true } } as const;
    return type === 'product' ? this.prisma.product.findUnique(query) : this.prisma.transaction.findUnique(query);
  }

  private async skip(id: number, contentHash?: string) {
    await this.prisma.inboundRecord.update({
      where: { id },
      data: { status: 'skipped', contentHash, processedAt: new Date() },
    });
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
