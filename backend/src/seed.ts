import { readFileSync } from 'node:fs';
import 'reflect-metadata';
import { PrismaService } from './prisma.service.js';

// コードの対応表の初期値。担当者が追加した対応は上書きしない。
const path = process.env.SEED_MAPPINGS;
if (path) {
  const data = JSON.parse(readFileSync(path, 'utf8')) as { kind: string; sourceCode: string; standardCode: string }[];
  const prisma = new PrismaService();
  await prisma.codeMapping.createMany({ data, skipDuplicates: true });
  await prisma.$disconnect();
}
