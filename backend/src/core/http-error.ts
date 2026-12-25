import { BadRequestException } from '@nestjs/common';

export function badRequest(message: string) {
  return new BadRequestException({ error: { code: 'BAD_REQUEST', message } });
}
