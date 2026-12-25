import { readFileSync } from 'node:fs';

// 画面の設定と検証は T3 で追加する
export interface TenantConfig {
  tenantId: string;
  erp: { provider: string };
}

export function loadTenantConfig(path = process.env.TENANT_CONFIG): TenantConfig {
  if (!path) throw new Error('TENANT_CONFIG が設定されていません');
  const config = JSON.parse(readFileSync(path, 'utf8')) as Partial<TenantConfig>;
  if (typeof config.tenantId !== 'string' || typeof config.erp?.provider !== 'string') {
    throw new Error(`テナント設定に tenantId と erp.provider が必要です: ${path}`);
  }
  return config as TenantConfig;
}
