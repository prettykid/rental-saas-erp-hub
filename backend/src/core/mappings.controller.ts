import { Body, ConflictException, Controller, Get, Inject, Post } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { badRequest } from './http-error.js';
import { STANDARD_CODES, type MappingKind } from './model.js';

// 権限の検査は T3 で追加する
@Controller('api/mappings')
export class MappingsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async list() {
    const mappings = await this.prisma.codeMapping.findMany({ orderBy: [{ kind: 'asc' }, { sourceCode: 'asc' }] });
    return { mappings, standardCodes: STANDARD_CODES };
  }

  @Post()
  async create(@Body() body: Record<string, unknown> | undefined) {
    const { kind, sourceCode, standardCode } = body ?? {};
    if (typeof kind !== 'string' || !Object.hasOwn(STANDARD_CODES, kind)) {
      throw badRequest(`kind は ${Object.keys(STANDARD_CODES).join('、')} のいずれかです`);
    }
    if (typeof sourceCode !== 'string' || sourceCode.trim() === '' || sourceCode.length > 200 || sourceCode.includes('\0')) {
      throw badRequest('sourceCode は1〜200文字で指定してください');
    }
    const allowed: readonly string[] = STANDARD_CODES[kind as MappingKind];
    if (typeof standardCode !== 'string' || !allowed.includes(standardCode)) {
      throw badRequest(`standardCode は ${allowed.join('、')} のいずれかです`);
    }
    // 反映済みの値と食い違わないよう、追加だけを認める
    const { count } = await this.prisma.codeMapping.createMany({
      data: [{ kind, sourceCode, standardCode }],
      skipDuplicates: true,
    });
    if (count === 0) {
      throw new ConflictException({ error: { code: 'CONFLICT', message: 'このコードの対応は登録済みです' } });
    }
    return { kind, sourceCode, standardCode };
  }
}
