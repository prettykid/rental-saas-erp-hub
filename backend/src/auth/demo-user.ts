import type { PrismaService } from '../prisma.service.js';

// 認証ではない。画面で選んだ架空の利用者を、IDで受け取るだけ。
export async function findDemoUser(prisma: PrismaService, header: string | undefined) {
  if (!header || !/^[1-9]\d{0,8}$/.test(header)) return null;
  return prisma.user.findUnique({ where: { id: Number(header) } });
}
