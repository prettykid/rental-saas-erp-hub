import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { createApp } from '../src/app.js';
import { InboundService } from '../src/core/inbound.service.js';
import { PrismaService } from '../src/prisma.service.js';

// このファイルは company-b の設定で起動する（テストはファイルごとに別のプロセス）
process.env.TENANT_CONFIG = '/tenants/company-b.json';

const dir = `${process.env.SAMPLES_DIR}/company-b`;
const json = (name: string) => JSON.parse(readFileSync(`${dir}/${name}.json`, 'utf8'));
const csv = (name: string) => readFileSync(`${dir}/${name}.csv`);

let app: INestApplication;
let url: string;
let prisma: PrismaService;
let inbound: InboundService;

before(async () => {
  assert.match(process.env.DATABASE_URL!, /\/erp_test$/);
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
  prisma = app.get(PrismaService);
  inbound = app.get(InboundService);
});

after(() => app.close());

beforeEach(async () => {
  await prisma.transactionLine.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.product.deleteMany();
  await prisma.inboundRecord.deleteMany();
  await prisma.inboundBatch.deleteMany();
  await prisma.codeMapping.deleteMany();
  await prisma.user.deleteMany();
  await prisma.codeMapping.createMany({ data: json('mappings') });
  await prisma.user.createMany({ data: json('users') });
});

async function upload(type: string, bytes: Uint8Array, role = 'cs') {
  const user = await prisma.user.findFirstOrThrow({ where: { role } });
  const form = new FormData();
  form.append('type', type);
  form.append('file', new Blob([new Uint8Array(bytes)]), '取引データ.csv');
  const response = await fetch(`${url}/api/imports/csv`, { method: 'POST', headers: { 'x-demo-user': String(user.id) }, body: form });
  return { status: response.status, body: (await response.json()) as any };
}

// サンプルは ASCII の部分だけを書き換え、Shift_JIS のまま使う
const replace = (name: string, from: string, to: string) =>
  Buffer.from(csv(name).toString('latin1').replace(from, to), 'latin1');

test('Shift_JIS のCSVから、商品と取引が反映される', async () => {
  assert.equal((await upload('product', csv('products'))).status, 202);
  assert.deepEqual((await upload('transaction', csv('transactions'))).body.accepted, 2);
  await inbound.processPending();

  const product = await prisma.product.findUniqueOrThrow({ where: { externalId: 'B-2001' } });
  assert.equal(product.name, '自走式高所作業車 12m, 屋内用');
  assert.equal(product.category, 'lifting');
  assert.equal(product.sourceUpdatedAt.toISOString(), '2026-11-30T23:30:00.000Z'); // JST 8:30
  const order = await prisma.transaction.findUniqueOrThrow({ where: { externalId: 'B-J0001' }, include: { lines: true } });
  assert.equal(order.customerName, '架空土木');
  assert.equal(order.status, 'ordered');
  assert.equal(order.lines.length, 2);
  assert.equal((await prisma.inboundBatch.findFirstOrThrow()).fileName, '取引データ.csv');
});

test('表計算ソフトで保存し直した日時の書き方も読める', async () => {
  await upload('product', csv('products'));
  const text = csv('transactions').toString('latin1').replaceAll('2026/12/05 11:00:00', '2026/12/5 9:05').replaceAll('2026/12/02', '2026/12/2');
  assert.equal((await upload('transaction', Buffer.from(text, 'latin1'))).status, 202);
  await inbound.processPending();

  const first = await prisma.transaction.findUniqueOrThrow({ where: { externalId: 'B-J0001' } });
  assert.equal(first.sourceUpdatedAt.toISOString(), '2026-12-05T00:05:00.000Z');
  const second = await prisma.transaction.findUniqueOrThrow({ where: { externalId: 'B-J0002' } });
  assert.equal(second.startDate.toISOString(), '2026-12-02T00:00:00.000Z');
});

test('同じファイルをもう一度取り込んでも、件数は増えない', async () => {
  for (let i = 0; i < 2; i++) await upload('product', csv('products'));
  await inbound.processPending();

  assert.equal(await prisma.product.count(), 3);
  assert.equal(await prisma.inboundRecord.count({ where: { status: 'skipped' } }), 3);
});

test('同じ取引の行で取引の項目が違う場合は、その取引だけを失敗にする', async () => {
  await upload('product', csv('products'));
  await upload('transaction', replace('transactions', 'B-J0001,T100', 'B-J0001,T999'));
  await inbound.processPending();

  assert.equal(await prisma.transaction.count(), 1);
  const failed = await prisma.inboundRecord.findFirstOrThrow({ where: { status: 'failed' } });
  assert.equal(failed.externalId, 'B-J0001');
  assert.match(failed.errorDetail!, /得意先コード/);
});

test('読めないファイルは、全体を受け付けない', async () => {
  const broken = [
    Buffer.from('商品番号,商品名称\n1,x\n', 'utf8'), // UTF-8
    Buffer.from('a,b\n1,2\n'), // 列の不足
    replace('products', '2026/12/04 17:10:00', '2026/02/30 17:10:00'),
    Buffer.alloc(0),
  ];
  for (const bytes of broken) assert.equal((await upload('product', bytes)).status, 400);
  assert.equal(await prisma.inboundBatch.count(), 0);
});

test('company-b では、JSONの受信口がない', async () => {
  const response = await fetch(`${url}/api/ingest/products`, { method: 'POST' });
  assert.equal(response.status, 404);
});

test('役割の権限は、会社の設定に従う', async () => {
  const bootstrap = async (role: string) => {
    const user = await prisma.user.findFirstOrThrow({ where: { role } });
    return (await (await fetch(`${url}/api/bootstrap`, { headers: { 'x-demo-user': String(user.id) } })).json()) as any;
  };
  const cs = await bootstrap('cs');
  assert.deepEqual(cs.permissions, ['data:read', 'import:upload', 'demo:reset']);
  assert.deepEqual(cs.menu, ['transactions', 'products', 'imports', 'mappings']);
  assert.equal(cs.features.showAmount, false);
  assert.equal(cs.primaryColor, 'orange');
  assert.equal(cs.statusLabels.shipped, '貸出中');
  assert.ok((await bootstrap('admin')).permissions.includes('mapping:edit'));
});

test('初期化すると、CSVのサンプルが入った状態になる', async () => {
  await withDemoMode('company-b', async () => {
    await upload('product', replace('products', 'DG', 'ZZ'));
    await inbound.processPending();
    await reset('cs');

    assert.equal(await prisma.product.count(), 4);
    assert.equal(await prisma.transaction.count(), 2);
    assert.equal(await prisma.inboundRecord.count({ where: { status: 'applied' } }), 6);
    assert.equal(await prisma.inboundRecord.count({ where: { status: 'failed' } }), 2);
  });
});

async function reset(role: string) {
  const user = await prisma.user.findFirstOrThrow({ where: { role } });
  const response = await fetch(`${url}/api/demo/reset`, { method: 'POST', headers: { 'x-demo-user': String(user.id) } });
  assert.equal(response.status, 204);
}

async function withDemoMode(company: string, run: () => Promise<void>) {
  Object.assign(process.env, {
    DEMO_MODE: 'true',
    SEED_SAMPLES: `${process.env.SAMPLES_DIR}/${company}`,
    SEED_MAPPINGS: `${process.env.SAMPLES_DIR}/${company}/mappings.json`,
  });
  try {
    await run();
  } finally {
    delete process.env.DEMO_MODE;
  }
}
