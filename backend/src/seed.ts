import { readFileSync } from 'node:fs';
import 'reflect-metadata';
import { PrismaService } from './prisma.service.js';
import { loadTenantConfig } from './tenants/config.js';

// 対応表と架空の利用者の初期値。画面で追加した内容は上書きしない。
const load = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T[];

const config = loadTenantConfig();
const prisma = new PrismaService();
const { SEED_MAPPINGS, SEED_USERS } = process.env;
if (SEED_MAPPINGS) {
  const data = load<{ kind: string; sourceCode: string; standardCode: string }>(SEED_MAPPINGS);
  await prisma.codeMapping.createMany({ data, skipDuplicates: true });
}
if (SEED_USERS) {
  const data = load<{ name: string; role: string }>(SEED_USERS);
  const unknown = data.find((user) => !config.roles[user.role]);
  if (unknown) throw new Error(`設定にない役割です: ${unknown.role}`);
  await prisma.user.createMany({ data, skipDuplicates: true });
}
await prisma.$disconnect();
