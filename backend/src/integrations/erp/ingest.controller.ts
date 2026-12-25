import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  Req,
  UseGuards,
  type RawBodyRequest,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiKeyGuard } from '../../auth/api-key.guard.js';
import { ERP_ADAPTER, type Envelope, type ErpAdapter } from '../../core/erp-adapter.js';
import { InboundService } from '../../core/inbound.service.js';
import { IngestError, type RecordType } from '../../core/model.js';

@Controller('api/ingest')
@UseGuards(ApiKeyGuard)
export class IngestController {
  constructor(
    @Inject(ERP_ADAPTER) private readonly adapter: ErpAdapter,
    @Inject(InboundService) private readonly inbound: InboundService,
  ) {}

  @Post('products')
  @HttpCode(202)
  products(@Body() body: unknown, @Req() request: RawBodyRequest<Request>) {
    return this.receive('product', body, request);
  }

  @Post('transactions')
  @HttpCode(202)
  transactions(@Body() body: unknown, @Req() request: RawBodyRequest<Request>) {
    return this.receive('transaction', body, request);
  }

  private receive(type: RecordType, body: unknown, request: RawBodyRequest<Request>) {
    if (this.adapter.provider !== 'json-api') throw new NotFoundException();
    let envelopes: Envelope[];
    try {
      envelopes = this.adapter.split(type, body);
    } catch (error) {
      if (!(error instanceof IngestError)) throw error;
      throw new BadRequestException({ error: { code: error.code, message: error.message } });
    }
    return this.inbound.receive('api', request.rawBody?.toString('utf8') ?? '', type, envelopes);
  }
}
