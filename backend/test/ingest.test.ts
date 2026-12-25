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
  await prisma.user.deleteMany();
  await prisma.user.createMany({ data: load('users') });
});

const userId = async (role: string) => String((await prisma.user.findFirstOrThrow({ where: { role } })).id);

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
  for (const broken of [{ ...second, itemCode: undefined }, { ...second, updatedAt: '2026-02-30T10:00:00+09:00' }, { ...second, updatedAt: '2026-12-01T10:00:00.000001Z' }, null]) {
    assert.equal((await send('products', { items: [first, broken] })).status, 400);
  }
  assert.equal(await prisma.inboundBatch.count(), 0);
});

test('APIキーが違う場合は受け付けない', async () => {
  assert.equal((await send('products', load('products'), 'wrong')).status, 401);
  assert.equal(await prisma.inboundBatch.count(), 0);
});

async function api(method: string, path: string, body?: unknown, user?: string) {
  const response = await fetch(`${url}/api/${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-demo-user': user ?? (await userId('operator')) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as any };
}

async function ingest(path: 'products' | 'transactions', body: unknown) {
  assert.equal((await send(path, body)).status, 202);
  await inbound.processPending();
}

const latest = () => prisma.inboundRecord.findFirstOrThrow({ orderBy: { id: 'desc' } });
const at = (day: string) => `2026-12-${day}T09:00:00+09:00`;

test('同じデータを2回送っても、件数は増えない', async () => {
  await ingest('products', load('products'));
  await ingest('transactions', load('transactions'));
  await ingest('products', load('products'));
  const orders = load('transactions');
  orders.orders[0].lines.reverse(); // 明細の並び順だけを変える
  await ingest('transactions', orders);

  assert.equal(await prisma.product.count(), 3);
  assert.equal(await prisma.transaction.count(), 2);
  assert.equal(await prisma.transactionLine.count(), 3);
  assert.equal(await prisma.inboundRecord.count({ where: { status: 'skipped' } }), 5);
});

test('古い版は、後から届いても値を戻さない', async () => {
  const [product] = load('products').items;
  await ingest('products', { items: [{ ...product, dailyRate: 9000, updatedAt: at('10') }] });
  await ingest('products', { items: [{ ...product, dailyRate: 100, updatedAt: at('05') }] });

  assert.equal((await prisma.product.findFirstOrThrow()).dailyRate, 9000);
  assert.equal((await latest()).status, 'skipped');
});

test('更新日時が同じで内容が違う場合は、失敗にする', async () => {
  const [product] = load('products').items;
  await ingest('products', { items: [product] });
  await ingest('products', { items: [{ ...product, dailyRate: 1 }] });

  assert.equal((await latest()).errorCode, 'CONFLICT');
  assert.equal((await prisma.product.findFirstOrThrow()).dailyRate, product.dailyRate);
});

test('新しい版の取引は、明細をすべて置き換える', async () => {
  await ingest('products', load('products'));
  const [order] = load('transactions').orders;
  await ingest('transactions', { orders: [order] });
  await ingest('transactions', { orders: [{ ...order, updatedAt: at('10'), lines: [order.lines[1]] }] });

  const lines = await prisma.transactionLine.findMany();
  assert.deepEqual(lines.map((l) => l.lineNo), [2]);
});

test('対応を追加して再処理すると、失敗した件を反映できる', async () => {
  const [product] = load('products').items;
  await ingest('products', { items: [{ ...product, categoryCode: 'C99' }] });
  const failed = await api('GET', 'imports?status=failed');
  assert.equal(failed.body.counts.failed, 1);

  const mapping = { kind: 'category', sourceCode: 'C99', standardCode: 'power' };
  assert.equal((await api('POST', 'mappings', mapping)).status, 201);
  const reprocessed = await api('POST', 'imports/reprocess', { ids: [failed.body.records[0].id] });
  assert.deepEqual(reprocessed.body, { accepted: 1 });
  await inbound.processPending();

  assert.equal((await latest()).status, 'applied');
  assert.equal(await prisma.product.count(), 1);
});

test('取引と商品をまとめて再処理しても、商品から反映される', async () => {
  const [product] = load('products').items;
  const [order] = load('transactions').orders;
  const single = { ...order, lines: [order.lines[0]] };
  await ingest('transactions', { orders: [single] });
  await ingest('products', { items: [{ ...product, categoryCode: 'C99' }] });
  const ids = (await prisma.inboundRecord.findMany()).map((r) => r.id);
  await api('POST', 'mappings', { kind: 'category', sourceCode: 'C99', standardCode: 'power' });
  await api('POST', 'imports/reprocess', { ids });
  await inbound.processPending();

  assert.equal(await prisma.transaction.count(), 1);
  assert.equal(await prisma.inboundRecord.count({ where: { status: 'applied' } }), 2);
});

test('新しい版が反映されると、古い版の失敗は解決済みになる', async () => {
  const [product] = load('products').items;
  await ingest('products', { items: [{ ...product, categoryCode: 'ZZ' }] });
  await ingest('products', { items: [{ ...product, updatedAt: at('10') }] });

  const { body } = await api('GET', 'imports');
  assert.equal(body.counts.failed, 0);
  assert.equal(body.records.length, 1);
  const old = await prisma.inboundRecord.findFirstOrThrow({ where: { status: 'failed' } });
  assert.notEqual(old.resolvedAt, null);
  assert.deepEqual((await api('POST', 'imports/reprocess', { ids: [old.id] })).body, { accepted: 0 });
});

test('対応表は、不正な値と登録済みのコードを受け付けない', async () => {
  const valid = { kind: 'unit', sourceCode: 'EA', standardCode: 'set' };
  assert.equal((await api('POST', 'mappings', valid)).status, 409);
  assert.equal((await api('POST', 'mappings', { ...valid, sourceCode: 'X', standardCode: 'power' })).status, 400);
  assert.equal((await api('POST', 'mappings', { ...valid, kind: 'toString' })).status, 400);
  assert.equal((await api('POST', 'imports/reprocess', { ids: ['1'] })).status, 400);
});

test('初期化すると、追加した対応と失敗が消えて、サンプルが入った状態になる', async () => {
  Object.assign(process.env, {
    DEMO_MODE: 'true',
    SEED_SAMPLES: `${samples}/company-a`,
    SEED_MAPPINGS: `${samples}/company-a/mappings.json`,
  });
  try {
    await api('POST', 'mappings', { kind: 'category', sourceCode: 'C99', standardCode: 'power' });
    const [product] = load('products').items;
    await ingest('products', { items: [{ ...product, itemCode: 'X', categoryCode: 'ZZ' }] });

    assert.equal((await api('POST', 'demo/reset', undefined, await userId('viewer'))).status, 403);
    const response = await fetch(`${url}/api/demo/reset`, { method: 'POST', headers: { 'x-demo-user': await userId('operator') } });
    assert.equal(response.status, 204);

    assert.equal(await prisma.product.count(), 4);
    assert.equal(await prisma.transaction.count(), 2);
    assert.equal(await prisma.inboundRecord.count({ where: { status: 'applied' } }), 6);
    assert.equal(await prisma.codeMapping.count(), load('mappings').length);

    const failed = await prisma.inboundRecord.findMany({ where: { status: 'failed' }, orderBy: { externalId: 'asc' } });
    assert.deepEqual(failed.map((r) => [r.externalId, r.errorCode]), [
      ['A-NEW-01', 'UNKNOWN_CODE'],
      ['SO-1003', 'PRODUCT_NOT_FOUND'],
    ]);
    // 参照する商品は届いているため、再処理だけで反映できる
    await api('POST', 'imports/reprocess', { ids: [failed[1]!.id] });
    await inbound.processPending();
    assert.equal(await prisma.transaction.count(), 3);
  } finally {
    delete process.env.DEMO_MODE;
  }
});

test('デモモードでない場合は、初期化できない', async () => {
  assert.equal((await api('POST', 'demo/reset')).status, 404);
});
