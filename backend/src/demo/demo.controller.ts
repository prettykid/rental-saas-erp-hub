import { Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { Require } from '../auth/permission.guard.js';
import { DemoService } from './demo.service.js';

@Controller('api/demo')
export class DemoController {
  constructor(@Inject(DemoService) private readonly demo: DemoService) {}

  @Post('reset')
  @HttpCode(204)
  @Require('demo:reset')
  reset() {
    return this.demo.reset();
  }
}
