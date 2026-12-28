import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TenantInterceptor } from './tenant.interceptor';
import { TenantsController } from './tenants.controller';
import { TenantsService } from './tenants.service';
import { EncryptionService } from '../configuration/encryption.service';

@Global()
@Module({
  imports: [],
  controllers: [TenantsController],
  providers: [
    TenantsService,
    EncryptionService,
    { provide: APP_INTERCEPTOR, useClass: TenantInterceptor },
  ],
  exports: [TenantsService],
})
export class TenantModule {}
