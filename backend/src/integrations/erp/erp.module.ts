import { Global, Module } from '@nestjs/common';
import { ERP_ADAPTER, type ErpAdapter } from '../../core/erp-adapter.js';
import { loadTenantConfig, type TenantConfig } from '../../tenants/config.js';
import { JsonApiAdapter } from './json-api.adapter.js';

export const TENANT_CONFIG = Symbol('TENANT_CONFIG');

// 使える方式はここに追加する
const ADAPTERS: Record<string, () => ErpAdapter> = {
  'json-api': () => new JsonApiAdapter(),
};

@Global()
@Module({
  providers: [
    { provide: TENANT_CONFIG, useFactory: () => loadTenantConfig() },
    {
      provide: ERP_ADAPTER,
      inject: [TENANT_CONFIG],
      useFactory: (config: TenantConfig) => {
        const create = ADAPTERS[config.erp.provider];
        if (!create) throw new Error(`未対応の erp.provider です: ${config.erp.provider}`);
        return create();
      },
    },
  ],
  exports: [TENANT_CONFIG, ERP_ADAPTER],
})
export class ErpModule {}
