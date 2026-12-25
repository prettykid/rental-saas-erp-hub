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

async function upload(type: string, bytes: Uint8Array, role = 'staff') {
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
  const staff = await bootstrap('staff');
  assert.deepEqual(staff.permissions, ['data:read', 'import:upload']);
  assert.deepEqual(staff.menu, ['transactions', 'products', 'imports', 'mappings']);
  assert.equal(staff.features.showAmount, false);
  assert.equal(staff.primaryColor, 'orange');
  assert.equal(staff.statusLabels.shipped, '貸出中');
  assert.ok((await bootstrap('manager')).permissions.includes('mapping:edit'));
});
