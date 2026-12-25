import { Global, Module } from '@nestjs/common';
import { loadTenantConfig, TENANT_CONFIG } from './config.js';

@Global()
@Module({ providers: [{ provide: TENANT_CONFIG, useFactory: loadTenantConfig }], exports: [TENANT_CONFIG] })
export class TenantModule {}
