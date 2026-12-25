import { Global, Module } from '@nestjs/common';
import { ImportsController } from './core/imports.controller.js';
import { InboundService } from './core/inbound.service.js';
import { MappingsController } from './core/mappings.controller.js';
import { Worker } from './core/worker.js';
import { HealthController } from './health.controller.js';
import { ErpModule } from './integrations/erp/erp.module.js';
import { IngestController } from './integrations/erp/ingest.controller.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
class PrismaModule {}

@Module({
  imports: [PrismaModule, ErpModule],
  controllers: [HealthController, IngestController, ImportsController, MappingsController],
  providers: [InboundService, Worker],
})
export class AppModule {}
