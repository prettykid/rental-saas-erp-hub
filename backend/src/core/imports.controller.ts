import { Body, Controller, Get, HttpCode, Inject, Post, Query } from '@nestjs/common';
import { Require } from '../auth/permission.guard.js';
import { PrismaService } from '../prisma.service.js';
import { badRequest } from './http-error.js';

const STATUSES = ['received', 'applied', 'skipped', 'failed'];

@Controller('api/imports')
export class ImportsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Require('data:read')
  async list(@Query('status') status?: unknown) {
    if (status !== undefined && !(typeof status === 'string' && STATUSES.includes(status))) {
      throw badRequest(`status は ${STATUSES.join('、')} のいずれかです`);
    }
    // 解決済みの失敗は、失敗の件数にも一覧にも含めない
    const open = { OR: [{ status: { not: 'failed' } }, { resolvedAt: null }] };
    const [groups, records] = await Promise.all([
      this.prisma.inboundRecord.groupBy({ by: ['status'], where: open, _count: true }),
      this.prisma.inboundRecord.findMany({
        where: { AND: [open, status ? { status } : {}] },
        orderBy: { id: 'desc' },
        take: 200,
        omit: { contentHash: true },
      }),
    ]);
    const counts = Object.fromEntries(STATUSES.map((s) => [s, groups.find((g) => g.status === s)?._count ?? 0]));
    return { counts, records };
  }

  @Post('reprocess')
  @HttpCode(202)
  @Require('record:reprocess')
  async reprocess(@Body() body: { ids?: unknown } | undefined) {
    const ids = body?.ids;
    const valid = (id: unknown) => Number.isInteger(id) && (id as number) > 0 && (id as number) <= 2_147_483_647;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every(valid)) {
      throw badRequest('ids に再処理する受信データのIDを1〜500件指定してください');
    }
    const { count } = await this.prisma.inboundRecord.updateMany({
      where: { id: { in: ids as number[] }, status: 'failed', resolvedAt: null },
      data: { status: 'received', errorCode: null, errorDetail: null, processedAt: null },
    });
    return { accepted: count };
  }
}
