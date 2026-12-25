import { readFileSync } from 'node:fs';
import { z } from 'zod';

export const TENANT_CONFIG = Symbol('TENANT_CONFIG');

export const PERMISSIONS = ['data:read', 'import:upload', 'record:reprocess', 'mapping:edit', 'demo:reset'] as const;
export type Permission = (typeof PERMISSIONS)[number];

const label = z.string().min(1).max(50);

// strictObject にして、綴りを間違えた項目が黙って無視されないようにする
const schema = z.strictObject({
  tenantId: z.string().min(1),
  displayName: label,
  // 成功（緑）と失敗（赤）の表示と紛らわしい色は選べないようにする
  primaryColor: z.enum(['indigo', 'orange', 'sky', 'violet']),
  erp: z.strictObject({ provider: z.enum(['json-api', 'csv-file']) }),
  menu: z.array(z.enum(['products', 'transactions', 'imports', 'mappings'])).min(1),
  statusLabels: z.strictObject({ ordered: label, shipped: label, returned: label, canceled: label }),
  features: z.strictObject({ showAmount: z.boolean() }),
  roles: z.record(z.string().min(1), z.array(z.enum(PERMISSIONS))),
});

export type TenantConfig = z.infer<typeof schema>;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** オブジェクトは項目ごとに上書きし、配列とそのほかの値は全体を置き換える。 */
export function merge(base: Json, override: Json): Json {
  const result: Json = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = result[key];
    result[key] = isObject(current) && isObject(value) ? merge(current, value) : value;
  }
  return result;
}

export function parseTenantConfig(defaults: Json, tenant: Json): TenantConfig {
  const result = schema.safeParse(merge(defaults, tenant));
  if (!result.success) throw new Error(`テナント設定が正しくありません\n${z.prettifyError(result.error)}`);
  return result.data;
}

function read(name: string): Json {
  const path = process.env[name];
  if (!path) throw new Error(`${name} が設定されていません`);
  return JSON.parse(readFileSync(path, 'utf8')) as Json;
}

export function loadTenantConfig(): TenantConfig {
  return parseTenantConfig(read('TENANT_DEFAULTS'), read('TENANT_CONFIG'));
}
