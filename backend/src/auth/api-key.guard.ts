import { createHash, timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

const digest = (value: string) => createHash('sha256').update(value).digest();

@Injectable()
export class ApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.ERP_API_KEY;
    const actual = context.switchToHttp().getRequest<Request>().header('x-api-key');
    // キーが未設定の場合は、すべて拒否する
    if (!expected || !actual || !timingSafeEqual(digest(actual), digest(expected))) {
      throw new UnauthorizedException({ error: { code: 'UNAUTHORIZED', message: 'APIキーが正しくありません' } });
    }
    return true;
  }
}
