import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../prisma.service.js';
import { TENANT_CONFIG, type Permission, type TenantConfig } from '../tenants/config.js';
import { findDemoUser } from './demo-user.js';

const PERMISSION = 'permission';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(TENANT_CONFIG) private readonly config: TenantConfig,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const permission = this.reflector.get<Permission>(PERMISSION, context.getHandler());
    const request = context.switchToHttp().getRequest<Request>();
    const user = await findDemoUser(this.prisma, request.header('x-demo-user'));
    if (!user) {
      throw new UnauthorizedException({ error: { code: 'UNAUTHORIZED', message: '利用者を選んでください' } });
    }
    // 役割名は見ず、設定で役割に割り当てた権限だけを確かめる
    if (!this.config.roles[user.role]?.includes(permission)) {
      throw new ForbiddenException({ error: { code: 'FORBIDDEN', message: 'この操作の権限がありません' } });
    }
    return true;
  }
}

export const Require = (permission: Permission) =>
  applyDecorators(SetMetadata(PERMISSION, permission), UseGuards(PermissionGuard));
