import {
  Controller, Get, Post, Patch, Delete, Body, Param, ParseIntPipe, UseGuards, Req,
} from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, MinLength } from 'class-validator';
import { UsersService } from './users.service';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { PLATFORM_ADMIN_ROLE } from '../tenant/tenant.constants';

class CreatePlatformUserDto {
  @IsString() username!: string;
  @IsString() @MinLength(6) password!: string;
}

class UpdatePlatformUserDto {
  @IsOptional() @IsString() username?: string;
  @IsOptional() @IsString() @MinLength(6) password?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

@UseGuards(RolesGuard)
@Roles(PLATFORM_ADMIN_ROLE)
@Controller('platform-users')
export class PlatformUsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  findAll() {
    return this.usersService.findPlatformUsers();
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.findPlatformUser(id);
  }

  @Post()
  create(@Body() dto: CreatePlatformUserDto) {
    return this.usersService.createPlatformUser(dto.username, dto.password);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePlatformUserDto,
    @Req() req: { user: { id: number } },
  ) {
    return this.usersService.updatePlatformUser(id, dto, req.user.id);
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @Req() req: { user: { id: number } }) {
    return this.usersService.removePlatformUser(id, req.user.id);
  }
}
