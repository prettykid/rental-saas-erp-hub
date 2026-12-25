import { Global, Module } from '@nestjs/common';
import { ImportsController } from './core/imports.controller.js';
import { InboundService } from './core/inbound.service.js';
import { MappingsController } from './core/mappings.controller.js';
import { ProductsController } from './core/products.controller.js';
import { TransactionsController } from './core/transactions.controller.js';
import { Worker } from './core/worker.js';
import { DemoController } from './demo/demo.controller.js';
import { DemoService } from './demo/demo.service.js';
import { HealthController } from './health.controller.js';
import { CsvController } from './integrations/erp/csv.controller.js';
import { ErpModule } from './integrations/erp/erp.module.js';
import { IngestController } from './integrations/erp/ingest.controller.js';
import { PrismaService } from './prisma.service.js';
import { BootstrapController } from './tenants/bootstrap.controller.js';
import { TenantModule } from './tenants/tenant.module.js';

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
class PrismaModule {}

@Module({
  imports: [PrismaModule, TenantModule, ErpModule],
  controllers: [
    HealthController,
    IngestController,
    CsvController,
    ImportsController,
    MappingsController,
    ProductsController,
    TransactionsController,
    BootstrapController,
    DemoController,
  ],
  providers: [InboundService, Worker, DemoService],
})
export class AppModule {}
