import { Controller, Get, Headers, Inject } from '@nestjs/common';
import { findDemoUser } from '../auth/demo-user.js';
import { PrismaService } from '../prisma.service.js';
import { TENANT_CONFIG, type TenantConfig } from './config.js';

@Controller('api')
export class BootstrapController {
  constructor(
    @Inject(TENANT_CONFIG) private readonly config: TenantConfig,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  /** 画面に必要な項目だけを返す。ERPの設定と、ほかの役割の権限は返さない。 */
  @Get('bootstrap')
  async bootstrap(@Headers('x-demo-user') header?: string) {
    const { displayName, primaryColor, menu, statusLabels, features, roles } = this.config;
    const user = await findDemoUser(this.prisma, header);
    return { displayName, primaryColor, menu, statusLabels, features, permissions: user ? (roles[user.role] ?? []) : [] };
  }

  @Get('demo-users')
  demoUsers() {
    return this.prisma.user.findMany({ orderBy: { id: 'asc' } });
  }
}
