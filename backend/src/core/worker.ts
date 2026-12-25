import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InboundService } from './inbound.service.js';

/** 配置ごとに1つだけ動く。前の処理が終わってから次を予約するため、並行して反映しない。 */
@Injectable()
export class Worker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(Worker.name);
  private timer?: NodeJS.Timeout;
  private running: Promise<unknown> = Promise.resolve();
  private stopped = false;

  constructor(@Inject(InboundService) private readonly inbound: InboundService) {}

  onApplicationBootstrap() {
    if (process.env.WORKER_DISABLED === 'true') return;
    this.schedule();
  }

  async onApplicationShutdown() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private schedule() {
    this.timer = setTimeout(() => {
      this.running = this.inbound
        .processPending()
        .catch((error) => this.logger.error('受信データを処理できません', error))
        .finally(() => {
          if (!this.stopped) this.schedule();
        });
    }, 1000);
  }
}
