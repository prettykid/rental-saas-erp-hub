import { CanActivate, Inject, Injectable, mixin, NotFoundException, type Type } from '@nestjs/common';
import { ERP_ADAPTER, type ErpAdapter } from '../../core/erp-adapter.js';

/** 選ばれていない方式の受信口は、認証や権限より先に 404 にする。 */
export function providerGuard(provider: string): Type<CanActivate> {
  @Injectable()
  class ProviderGuard implements CanActivate {
    constructor(@Inject(ERP_ADAPTER) private readonly adapter: ErpAdapter) {}

    canActivate(): boolean {
      if (this.adapter.provider !== provider) throw new NotFoundException();
      return true;
    }
  }
  return mixin(ProviderGuard);
}
