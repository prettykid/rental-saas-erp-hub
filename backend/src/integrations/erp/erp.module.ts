import { Global, Module } from '@nestjs/common';
import { ERP_ADAPTER, type ErpAdapter } from '../../core/erp-adapter.js';
import { TENANT_CONFIG, type TenantConfig } from '../../tenants/config.js';
import { CsvFileAdapter } from './csv-file.adapter.js';
import { JsonApiAdapter } from './json-api.adapter.js';

// 使える方式はここに追加する
const ADAPTERS: Record<string, () => ErpAdapter> = {
  'json-api': () => new JsonApiAdapter(),
  'csv-file': () => new CsvFileAdapter(),
};

@Global()
@Module({
  providers: [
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
  exports: [ERP_ADAPTER],
})
export class ErpModule {}
