import { Controller, Get, Inject, NotFoundException, Param, ParseIntPipe, Query } from '@nestjs/common';
import { Require } from '../auth/permission.guard.js';
import { PrismaService } from '../prisma.service.js';
import { badRequest } from './http-error.js';
import { optionalText } from './query.js';
import { isDate } from './validate.js';

function optionalDate(value: unknown, name: string) {
  const text = optionalText(value, name);
  if (text && !isDate(text)) throw badRequest(`${name} は YYYY-MM-DD で指定してください`);
  return text ? new Date(`${text}T00:00:00Z`) : undefined;
}

@Controller('api/transactions')
export class TransactionsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** from と to は、レンタル期間が重なる取引を探す。 */
  @Get()
  @Require('data:read')
  list(@Query('q') q?: unknown, @Query('status') status?: unknown, @Query('from') from?: unknown, @Query('to') to?: unknown) {
    const text = optionalText(q, 'q');
    const match = text ? { contains: text, mode: 'insensitive' as const } : undefined;
    const start = optionalDate(from, 'from');
    const end = optionalDate(to, 'to');
    return this.prisma.transaction.findMany({
      where: {
        status: optionalText(status, 'status'),
        ...(match && { OR: [{ externalId: match }, { customerName: match }, { customerCode: match }] }),
        ...(start && { endDate: { gte: start } }),
        ...(end && { startDate: { lte: end } }),
      },
      orderBy: [{ startDate: 'desc' }, { externalId: 'asc' }],
      take: 200,
    });
  }

  @Get(':id')
  @Require('data:read')
  async detail(@Param('id', ParseIntPipe) id: number) {
    const transaction =
      id > 0 && id <= 2_147_483_647
        ? await this.prisma.transaction.findUnique({
            where: { id },
            include: { lines: { orderBy: { lineNo: 'asc' }, include: { product: true } } },
          })
        : null;
    if (!transaction) throw new NotFoundException({ error: { code: 'NOT_FOUND', message: '取引がありません' } });
    const record = await this.prisma.inboundRecord.findUnique({
      where: { id: transaction.recordId },
      select: { id: true, raw: true, sourceUpdatedAt: true },
    });
    return { ...transaction, record };
  }
}
