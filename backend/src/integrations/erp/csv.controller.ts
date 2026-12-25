import { Body, Controller, HttpCode, Inject, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Require } from '../../auth/permission.guard.js';
import { ERP_ADAPTER, type Envelope, type ErpAdapter } from '../../core/erp-adapter.js';
import { badRequest } from '../../core/http-error.js';
import { InboundService } from '../../core/inbound.service.js';
import { IngestError } from '../../core/model.js';
import { decodeShiftJis } from './csv-file.adapter.js';
import { providerGuard } from './provider.guard.js';

@Controller('api/imports')
@UseGuards(providerGuard('csv-file'))
export class CsvController {
  constructor(
    @Inject(ERP_ADAPTER) private readonly adapter: ErpAdapter,
    @Inject(InboundService) private readonly inbound: InboundService,
  ) {}

  @Post('csv')
  @HttpCode(202)
  @Require('import:upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 1024 * 1024, files: 1, fields: 5 } }))
  async upload(@UploadedFile() file: Express.Multer.File | undefined, @Body() body: { type?: unknown } | undefined) {
    const type = body?.type;
    if (type !== 'product' && type !== 'transaction') throw badRequest('type は product か transaction です');
    if (!file) throw badRequest('CSVファイルを指定してください');
    let text: string;
    let envelopes: Envelope[];
    try {
      text = decodeShiftJis(file.buffer);
      envelopes = this.adapter.split(type, text);
    } catch (error) {
      if (!(error instanceof IngestError)) throw error;
      throw badRequest(error.message);
    }
    // multer はファイル名を latin1 として読むため、UTF-8 に戻す
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200);
    return this.inbound.receive('csv', text, type, envelopes, fileName);
  }
}
