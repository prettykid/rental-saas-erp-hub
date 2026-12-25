import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { createApp } from '../src/app.js';
import { InboundService } from '../src/core/inbound.service.js';
import { PrismaService } from '../src/prisma.service.js';

const samples = process.env.SAMPLES_DIR!;
const load = (name: string) => JSON.parse(readFileSync(`${samples}/company-a/${name}.json`, 'utf8'));

let app: INestApplication;
let url: string;
let prisma: PrismaService;
let inbound: InboundService;

before(async () => {
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
  prisma = app.get(PrismaService);
  inbound = app.get(InboundService);
});

after(() => app.close());

beforeEach(async () => {
  // テスト専用のDB（erp_test）だけを空にする
  assert.match(process.env.DATABASE_URL!, /\/erp_test$/);
  await prisma.transactionLine.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.product.deleteMany();
  await prisma.inboundRecord.deleteMany();
  await prisma.inboundBatch.deleteMany();
  await prisma.codeMapping.deleteMany();
  await prisma.codeMapping.createMany({ data: load('mappings') });
});

async function send(path: string, body: unknown, key = process.env.ERP_API_KEY!) {
  const response = await fetch(`${url}/api/ingest/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('サンプルの商品と取引が反映される', async () => {
  const products = load('products');
  const orders = load('transactions');
  assert.equal((await send('products', products)).status, 202);
  assert.equal((await send('transactions', orders)).status, 202);
  await inbound.processPending();

  assert.equal(await prisma.product.count(), products.items.length);
  const saved = await prisma.transaction.findUniqueOrThrow({
    where: { externalId: 'SO-1001' },
    include: { lines: { orderBy: { lineNo: 'asc' }, include: { product: true } } },
  });
  assert.equal(saved.status, 'ordered');
  assert.equal(saved.startDate.toISOString(), '2026-12-07T00:00:00.000Z');
  assert.deepEqual(saved.lines.map((l) => [l.product.externalId, l.quantity]), [['A-GEN-25', 2], ['A-LIFT-08', 1]]);
  assert.equal(await prisma.inboundRecord.count({ where: { status: 'applied' } }), products.items.length + orders.orders.length);
});

test('失敗した件があっても、ほかの件は反映される', async () => {
  const [first, second] = load('products').items;
  await send('products', { items: [{ ...first, categoryCode: 'ZZ' }, second] });
  await inbound.processPending();

  assert.equal(await prisma.product.count(), 1);
  const failed = await prisma.inboundRecord.findFirstOrThrow({ where: { status: 'failed' } });
  assert.equal(failed.errorCode, 'UNKNOWN_CODE');
  assert.match(failed.errorDetail!, /ZZ/);
});

test('商品がない取引は、明細を含めて反映しない', async () => {
  await send('transactions', load('transactions'));
  await inbound.processPending();

  assert.equal(await prisma.transaction.count(), 0);
  assert.equal(await prisma.transactionLine.count(), 0);
  assert.equal(await prisma.inboundRecord.count({ where: { errorCode: 'PRODUCT_NOT_FOUND' } }), load('transactions').orders.length);
});

test('不正な値は失敗にする', async () => {
  const [product] = load('products').items;
  await send('products', { items: [{ ...product, dailyRate: -1 }] });
  await inbound.processPending();

  const failed = await prisma.inboundRecord.findFirstOrThrow();
  assert.equal(failed.errorCode, 'INVALID_VALUE');
});

test('識別項目が読めない件がある場合は、全体を受け付けない', async () => {
  const [first, second] = load('products').items;
  for (const broken of [{ ...second, itemCode: undefined }, { ...second, updatedAt: '2026-02-30T10:00:00+09:00' }, null]) {
    assert.equal((await send('products', { items: [first, broken] })).status, 400);
  }
  assert.equal(await prisma.inboundBatch.count(), 0);
});

test('APIキーが違う場合は受け付けない', async () => {
  assert.equal((await send('products', load('products'), 'wrong')).status, 401);
  assert.equal(await prisma.inboundBatch.count(), 0);
});
