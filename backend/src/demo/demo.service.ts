import { readFileSync } from 'node:fs';
import { Inject, Injectable, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { ERP_ADAPTER, type ErpAdapter } from '../core/erp-adapter.js';
import { InboundService } from '../core/inbound.service.js';
import type { RecordType } from '../core/model.js';
import { decodeShiftJis } from '../integrations/erp/csv-file.adapter.js';
import { PrismaService } from '../prisma.service.js';

export const isDemoMode = () => process.env.DEMO_MODE === 'true';

// 配列の順に受信して反映する。2回目の取引は商品より先に届くため失敗し、
// その後で商品が届くので、画面の「再処理」だけで反映できる状態になる。
const STEPS: { type: RecordType; name: string }[][] = [
  [
    { type: 'product', name: 'products' },
    { type: 'transaction', name: 'transactions' },
  ],
  [{ type: 'transaction', name: 'late-transactions' }],
  // 対応表にないコードの商品を含み、対応を追加してから再処理する例になる
  [{ type: 'product', name: 'late-products' }],
];

/** デモ用。受信データを消して、サンプルを通常の受信と同じ流れで登録し直す。 */
@Injectable()
export class DemoService implements OnApplicationBootstrap {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ERP_ADAPTER) private readonly adapter: ErpAdapter,
    @Inject(InboundService) private readonly inbound: InboundService,
  ) {}

  /** 初回の起動では、初期化と同じ状態にする。 */
  async onApplicationBootstrap() {
    if (isDemoMode() && (await this.prisma.inboundBatch.count()) === 0) await this.reset();
  }

  async reset() {
    if (!isDemoMode()) throw new NotFoundException();
    // ファイルを先に読み、読めない場合は何も消さない
    const steps = STEPS.map((step) => step.map(({ type, name }) => this.sample(type, name)));
    const mappings = JSON.parse(readFileSync(process.env.SEED_MAPPINGS!, 'utf8'));
    // ワーカーが反映している途中で消さないようにする
    await this.inbound.exclusive(async () => {
      await this.prisma.$transaction([
        this.prisma.transactionLine.deleteMany(),
        this.prisma.transaction.deleteMany(),
        this.prisma.product.deleteMany(),
        this.prisma.inboundRecord.deleteMany(),
        this.prisma.inboundBatch.deleteMany(),
        this.prisma.codeMapping.deleteMany(),
        this.prisma.codeMapping.createMany({ data: mappings }),
      ]);
    });
    for (const samples of steps) {
      for (const { type, source, fileName, raw, body } of samples) {
        await this.inbound.receive(source, raw, type, this.adapter.split(type, body), fileName);
      }
      await this.inbound.processPending();
    }
  }

  private sample(type: RecordType, name: string) {
    const csv = this.adapter.provider === 'csv-file';
    const fileName = `${name}.${csv ? 'csv' : 'json'}`;
    const bytes = readFileSync(`${process.env.SEED_SAMPLES}/${fileName}`);
    const raw = csv ? decodeShiftJis(bytes) : bytes.toString('utf8');
    return { type, raw, body: csv ? raw : JSON.parse(raw), source: csv ? 'csv' : 'api', fileName: csv ? fileName : undefined };
  }
}
