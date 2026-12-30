import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { IsDateString, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import { Roles } from '../auth/roles.decorator';
import { PLATFORM_ADMIN_ROLE } from './tenant.constants';
import { TenantsService } from './tenants.service';

class CreateTenantDto {
  @IsString() name!: string;
  @IsString() slug!: string;
  @IsString() adminUsername!: string;
  @IsString() @MinLength(6) adminPassword!: string;
  @IsOptional() @IsDateString() licenseStartsAt?: string;
  @IsOptional() @IsDateString() licenseEndsAt?: string;
}

class UpdateTenantDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsIn(['active', 'inactive', 'suspended']) status?: string;
  @IsOptional() @IsDateString() licenseStartsAt?: string;
  @IsOptional() @IsDateString() licenseEndsAt?: string;
}

class CreateApiKeyDto {
  @IsOptional() @IsString() name?: string;
}

@Roles(PLATFORM_ADMIN_ROLE)
@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

  @Get()
  findAll() {
    return this.tenants.findAll();
  }

  @Post()
  create(@Body() dto: CreateTenantDto) {
    return this.tenants.create(dto);
  }

  @Get(':id/api-keys')
  listKeys(@Param('id') id: string) {
    return this.tenants.listApiKeys(id);
  }

  @Post(':id/api-keys')
  createKey(@Param('id') id: string, @Body() dto: CreateApiKeyDto) {
    return this.tenants.createApiKey(id, dto.name ?? 'Default');
  }

  @Post(':id/api-keys/:keyId/revoke')
  revokeKey(@Param('id') id: string, @Param('keyId') keyId: string) {
    return this.tenants.revokeApiKey(id, keyId);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.tenants.findOne(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateTenantDto) {
    return this.tenants.update(id, dto);
  }
}
