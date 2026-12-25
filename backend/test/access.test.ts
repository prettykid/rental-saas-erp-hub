import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { createApp } from '../src/app.js';
import { PrismaService } from '../src/prisma.service.js';
import { parseTenantConfig } from '../src/tenants/config.js';

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const defaults = () => json(process.env.TENANT_DEFAULTS!);
const tenant = () => json(process.env.TENANT_CONFIG!);

let app: INestApplication;
let url: string;
let viewer: string;

before(async () => {
  assert.match(process.env.DATABASE_URL!, /\/erp_test$/);
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
  const prisma = app.get(PrismaService);
  await prisma.user.deleteMany();
  await prisma.user.createMany({ data: json(`${process.env.SAMPLES_DIR}/company-a/users.json`) });
  viewer = String((await prisma.user.findFirstOrThrow({ where: { role: 'viewer' } })).id);
});

after(() => app.close());

const call = (method: string, path: string, user?: string) =>
  fetch(`${url}/api/${path}`, { method, headers: user ? { 'x-demo-user': user } : {} });

test('利用者を選ばない場合は 401 になる', async () => {
  for (const user of [undefined, '999999', 'abc']) {
    assert.equal((await call('GET', 'products', user)).status, 401);
  }
});

test('権限のない操作は 403 になる', async () => {
  for (const path of ['products', 'transactions', 'imports', 'mappings']) {
    assert.equal((await call('GET', path, viewer)).status, 200);
  }
  assert.equal((await call('POST', 'imports/reprocess', viewer)).status, 403);
  assert.equal((await call('POST', 'mappings', viewer)).status, 403);
});

test('bootstrap は、自分の権限と画面の設定だけを返す', async () => {
  const body = (await (await call('GET', 'bootstrap', viewer)).json()) as Record<string, unknown>;
  assert.deepEqual(body.permissions, ['data:read']);
  assert.deepEqual(Object.keys(body).sort(), ['demoImport', 'demoMode', 'displayName', 'features', 'menu', 'permissions', 'primaryColor', 'statusLabels']);
});

test('テナントの値は、オブジェクトは項目ごと、配列は全体を上書きする', () => {
  const config = parseTenantConfig(defaults(), { ...tenant(), statusLabels: { ordered: '受付' }, menu: ['transactions'] });
  assert.equal(config.statusLabels.ordered, '受付');
  assert.equal(config.statusLabels.shipped, '出荷済み');
  assert.deepEqual(config.menu, ['transactions']);
});

test('不正な設定では起動できない', () => {
  for (const override of [
    { erp: { provider: 'sap' } },
    { menu: ['settings'] },
    { featurs: { showAmount: false } },
    { statusLabels: { lost: '紛失' } },
    { primaryColor: 'green' },
    { roles: { admin: ['data:delete'] } },
  ]) {
    assert.throws(() => parseTenantConfig(defaults(), { ...tenant(), ...override }), /テナント設定が正しくありません/);
  }
});

test('company-a では、CSVの受信口がない', async () => {
  assert.equal((await call('POST', 'imports/csv', viewer)).status, 404);
});
