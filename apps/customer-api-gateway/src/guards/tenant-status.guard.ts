import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  OnModuleInit,
} from '@nestjs/common';
import { ClientGrpc } from '@nestjs/microservices';
import { CIRCUIT_BREAKER_SERVICE, type ICircuitBreakerService } from '@repo/circuit-breaker';
import type { TenantServiceClient } from '@repo/proto/tenant';
import { lastValueFrom } from 'rxjs';
import { RedisService } from '../services/redis.service.js';

@Injectable()
export class TenantStatusGuard implements CanActivate, OnModuleInit {
  private _tenantService!: TenantServiceClient;

  constructor(
    @Inject('TENANT_PACKAGE') private readonly _tenantClient: ClientGrpc,
    @Inject(RedisService) private readonly _redisService: RedisService,
    @Inject(CIRCUIT_BREAKER_SERVICE)
    private readonly _circuitBreakerService: ICircuitBreakerService,
  ) {}

  onModuleInit() {
    this._tenantService = this._circuitBreakerService.wrapGrpcClient(
      'tenant-service',
      this._tenantClient.getService<TenantServiceClient>('TenantService'),
    );
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const rawTenantId = req.body?.tenant_id || req.query?.tenant_id || req.headers?.['x-tenant-id'];

    if (!rawTenantId || typeof rawTenantId !== 'string' || !rawTenantId.trim()) {
      return true;
    }

    const tenantId = rawTenantId.trim();
    let status = await this._redisService.getTenantStatus(tenantId);

    if (!status) {
      try {
        const tenantResp = await lastValueFrom(
          this._tenantService.getTenantById({ tenant_id: tenantId }),
        );
        status = (tenantResp?.tenant?.status || 'active').trim().toLowerCase();
        await this._redisService.setTenantStatus(tenantId, status);
      } catch {
       
        status = 'active';
      }
    }

    if (status === 'suspended') {
      throw new ForbiddenException(
        'This assistant is temporarily unavailable. Please contact the business directly.',
      );
    }

    return true;
  }
}
