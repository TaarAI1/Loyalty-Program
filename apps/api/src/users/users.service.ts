import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { EncryptionService } from '../configuration/encryption.service';
import { runWithBypass } from '../tenant/tenant-context';
import { PLATFORM_ADMIN_ROLE } from '../tenant/tenant.constants';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
  ) {}

  async findAll() {
    const users = await this.prisma.user.findMany({
      select: { id: true, username: true, role: true, isActive: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    return users;
  }

  async findOneForAdmin(id: number) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, username: true, role: true, passwordEncrypted: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return {
      id: user.id,
      username: user.username,
      role: user.role,
      password: user.passwordEncrypted
        ? this.encryption.decryptIfNeeded(user.passwordEncrypted)
        : '',
    };
  }

  async create(username: string, password: string, role: string) {
    const exists = await runWithBypass(() => this.prisma.user.findUnique({ where: { username } }));
    if (exists) throw new ConflictException('Username already taken');
    const hash = await bcrypt.hash(password, 10);
    const user = await this.prisma.user.create({
      data: {
        username,
        passwordHash: hash,
        passwordEncrypted: this.encryption.encrypt(password),
        role,
      },
      select: { id: true, username: true, role: true, isActive: true, createdAt: true },
    });
    return user;
  }

  async update(id: number, dto: { username?: string; password?: string; role?: string; isActive?: boolean }) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    if (user.username === 'admin' && dto.username && dto.username !== 'admin') {
      throw new ConflictException('Cannot rename the default admin user');
    }
    const data: Record<string, unknown> = {};
    if (dto.username && dto.username !== user.username) {
      const taken = await runWithBypass(() => this.prisma.user.findUnique({ where: { username: dto.username } }));
      if (taken) throw new ConflictException('Username already taken');
      data['username'] = dto.username;
    }
    if (dto.password) {
      data['passwordHash'] = await bcrypt.hash(dto.password, 10);
      data['passwordEncrypted'] = this.encryption.encrypt(dto.password);
    }
    if (dto.role) data['role'] = dto.role;
    if (dto.isActive !== undefined) data['isActive'] = dto.isActive;
    return this.prisma.user.update({
      where: { id },
      data,
      select: { id: true, username: true, role: true, isActive: true, createdAt: true },
    });
  }

  async remove(id: number) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    if (user.username === 'admin') throw new ConflictException('Cannot delete default admin');
    await this.prisma.user.delete({ where: { id } });
    return { success: true };
  }

  async findPlatformUsers() {
    return runWithBypass(() =>
      this.prisma.user.findMany({
        where: { role: PLATFORM_ADMIN_ROLE },
        select: { id: true, username: true, role: true, isActive: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
    );
  }

  async findPlatformUser(id: number) {
    const user = await runWithBypass(() =>
      this.prisma.user.findFirst({
        where: { id, role: PLATFORM_ADMIN_ROLE },
        select: { id: true, username: true, role: true, passwordEncrypted: true },
      }),
    );
    if (!user) throw new NotFoundException('User not found');
    return {
      id: user.id,
      username: user.username,
      role: user.role,
      password: user.passwordEncrypted ? this.encryption.decryptIfNeeded(user.passwordEncrypted) : '',
    };
  }

  async createPlatformUser(username: string, password: string) {
    const exists = await runWithBypass(() => this.prisma.user.findUnique({ where: { username } }));
    if (exists) throw new ConflictException('Username already taken');
    const hash = await bcrypt.hash(password, 10);
    return runWithBypass(() =>
      this.prisma.user.create({
        data: {
          username,
          passwordHash: hash,
          passwordEncrypted: this.encryption.encrypt(password),
          role: PLATFORM_ADMIN_ROLE,
          tenantId: null,
        },
        select: { id: true, username: true, role: true, isActive: true, createdAt: true },
      }),
    );
  }

  async updatePlatformUser(
    id: number,
    dto: { username?: string; password?: string; isActive?: boolean },
    actorId: number,
  ) {
    const user = await runWithBypass(() =>
      this.prisma.user.findFirst({ where: { id, role: PLATFORM_ADMIN_ROLE } }),
    );
    if (!user) throw new NotFoundException('User not found');
    if (user.username === 'platform' && dto.username && dto.username !== 'platform') {
      throw new ConflictException('Cannot rename the default platform user');
    }
    if (dto.isActive === false && user.id === actorId) {
      throw new ConflictException('Cannot deactivate your own account');
    }
    const data: Record<string, unknown> = {};
    if (dto.username && dto.username !== user.username) {
      const taken = await runWithBypass(() => this.prisma.user.findUnique({ where: { username: dto.username } }));
      if (taken) throw new ConflictException('Username already taken');
      data['username'] = dto.username;
    }
    if (dto.password) {
      data['passwordHash'] = await bcrypt.hash(dto.password, 10);
      data['passwordEncrypted'] = this.encryption.encrypt(dto.password);
    }
    if (dto.isActive !== undefined) data['isActive'] = dto.isActive;
    return runWithBypass(() =>
      this.prisma.user.update({
        where: { id },
        data,
        select: { id: true, username: true, role: true, isActive: true, createdAt: true },
      }),
    );
  }

  async removePlatformUser(id: number, actorId: number) {
    const user = await runWithBypass(() =>
      this.prisma.user.findFirst({ where: { id, role: PLATFORM_ADMIN_ROLE } }),
    );
    if (!user) throw new NotFoundException('User not found');
    if (user.username === 'platform') throw new ConflictException('Cannot delete the default platform user');
    if (user.id === actorId) throw new ConflictException('Cannot delete your own account');
    await runWithBypass(() => this.prisma.user.delete({ where: { id } }));
    return { success: true };
  }
}
