import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { runWithBypass } from '../tenant/tenant-context';

export interface JwtPayload {
  sub: number;
  username: string;
  role: string;
  tenantId?: string | null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_SECRET') ?? 'loyalty-jwt-secret-change-in-prod',
    });
  }

  async validate(payload: JwtPayload) {
    const user = await runWithBypass(async () =>
      this.prisma.user.findUnique({ where: { id: payload.sub } }),
    );
    if (!user || !user.isActive) throw new UnauthorizedException();
    return { id: user.id, username: user.username, role: user.role, tenantId: user.tenantId };
  }
}
