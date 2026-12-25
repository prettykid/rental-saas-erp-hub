import { Controller, Get, Inject, Query } from '@nestjs/common';
import { Require } from '../auth/permission.guard.js';
import { PrismaService } from '../prisma.service.js';
import { optionalText } from './query.js';

@Controller('api/products')
export class ProductsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Require('data:read')
  list(@Query('q') q?: unknown, @Query('category') category?: unknown) {
    const text = optionalText(q, 'q');
    const match = text ? { contains: text, mode: 'insensitive' as const } : undefined;
    return this.prisma.product.findMany({
      where: {
        category: optionalText(category, 'category'),
        ...(match && { OR: [{ name: match }, { externalId: match }] }),
      },
      orderBy: { externalId: 'asc' },
      take: 200,
    });
  }
}
