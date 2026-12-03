import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  OnModuleInit,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientGrpc } from '@nestjs/microservices';
import { SkipThrottle } from '@nestjs/throttler';
import { SuperAdminTierConfigServiceClient } from '@repo/proto/superadmin';
import { TenantServiceClient } from '@repo/proto/tenant';
import { ZodValidationPipe } from 'nestjs-zod';
import { lastValueFrom } from 'rxjs';
import { STATIC_TIER_CONFIGS, type TierConfig } from '../../constants/tiers.constant.js';
import { API_ROUTES } from '../../constants/routes.constant.js';
import { RESPONSE_MESSAGES } from '../../constants/messages.constant.js';
import { Roles } from '../../decorators/roles.decorator.js';
import { RolesGuard } from '../../guards/roles.guard.js';
import { PaddleWebhookGuard } from '../../guards/paddle-webhook.guard.js';
import { AuthenticatedTenantRequest, TenantAuthGuard } from '../../guards/tenant-auth.guard.js';
import { RedisService } from '../../services/redis.service.js';
import { CIRCUIT_BREAKER_SERVICE, ICircuitBreakerService } from '@repo/circuit-breaker';
import { PaddleWebhookDto } from './dtos/paddle-webhook.dto.js';
import { CreateCheckoutDto } from './dtos/checkout.dto.js';
import { CancelSubscriptionDto } from './dtos/cancel-subscription.dto.js';

@Controller(API_ROUTES.TENANT.BILLING.BASE)
export class BillingController implements OnModuleInit {
  private readonly _logger = new Logger(BillingController.name);
  private _tenantService!: TenantServiceClient;
  private _tierConfigService!: SuperAdminTierConfigServiceClient;

  constructor(
    @Inject('TENANT_PACKAGE') private readonly _tenantClient: ClientGrpc,
    @Inject('SUPERADMIN_PACKAGE') private readonly _superadminClient: ClientGrpc,
    @Inject(RedisService) private readonly _redisService: RedisService,
    @Inject(ConfigService) private readonly _configService: ConfigService,
    @Inject(CIRCUIT_BREAKER_SERVICE)
    private readonly _circuitBreakerService: ICircuitBreakerService,
  ) {}

  onModuleInit() {
    this._tenantService = this._circuitBreakerService.wrapGrpcClient(
      'tenant-service',
      this._tenantClient.getService<TenantServiceClient>('TenantService'),
    );
    this._tierConfigService = this._circuitBreakerService.wrapGrpcClient(
      'superadmin-service',
      this._superadminClient.getService<SuperAdminTierConfigServiceClient>(
        'SuperAdminTierConfigService',
      ),
    );
  }

  private _getTenantId(req: AuthenticatedTenantRequest): string {
    const tenantId = req.tenant?.tenant_id || req.dashboardUser?.tenant_id;
    if (!tenantId) {
      throw new UnauthorizedException(RESPONSE_MESSAGES.AUTH.TENANT_CONTEXT_MISSING);
    }
    return tenantId;
  }

  @Get('/test')
  getTest() {
    return {
      message: 'Successs',
    };
  }

  @Get(API_ROUTES.TENANT.BILLING.CONFIG)
  getPaddleConfig() {
    const environment =
      this._configService.get<string>('PADDLE_ENVIRONMENT') === 'production'
        ? 'production'
        : 'sandbox';
    return {
      message: 'Paddle billing configuration retrieved',
      data: {
        environment,
        client_token: this._configService.get<string>('PADDLE_CLIENT_TOKEN') || '',
        prices: {
          pro: this._configService.get<string>('PADDLE_PRICE_ID_PRO') || '',
          business: this._configService.get<string>('PADDLE_PRICE_ID_BUSINESS') || '',
          enterprise: this._configService.get<string>('PADDLE_PRICE_ID_ENTERPRISE') || '',
        },
      },
    };
  }

  @Get(API_ROUTES.TENANT.BILLING.TIERS)
  async getPublicTiers() {
    let tiers = await this._redisService.getCachedAllTierConfigsRaw();

    if (!tiers) {
      try {
        const res = await lastValueFrom(this._tierConfigService.listTierConfigs({}));
        if (res.configs && res.configs.length > 0) {
          tiers = {};
          for (const item of res.configs) {
            tiers[item.tier] = {
              tier: item.tier,
              name: item.name,
              max_agents: Number(item.max_agents),
              max_services: Number(item.max_services),
              max_resources: Number(item.max_resources),
              max_kb_docs: Number(item.max_kb_docs),
              max_kb_doc_size_mb: Number(item.max_kb_doc_size_mb),
              weekly_token_limit: Number(item.weekly_token_limit),
              rate_limit_rpm: Number(item.rate_limit_rpm),
              weekly_crawl_limit: Number(
                item.weekly_crawl_limit ?? (item.tier === 'enterprise' ? -1 : 5),
              ),
              status: (['active', 'deprecated', 'inactive'].includes(item.status)
                ? item.status
                : 'active') as TierConfig['status'],
              description: item.description,
            };
          }
        }
      } catch (err: any) {
        this._logger.warn(
          `Could not fetch tiers via identity-tenant gRPC, using static fallback: ${err?.message}`,
        );
      }
    }

    const resolvedTiers: Record<string, TierConfig> = tiers || { ...STATIC_TIER_CONFIGS };

    return {
      message: 'Subscription tiers retrieved successfully',
      data: {
        tiers: resolvedTiers,
      },
    };
  }

  @Get(API_ROUTES.TENANT.BILLING.SUBSCRIPTION)
  @UseGuards(TenantAuthGuard, RolesGuard)
  @Roles('tenant_owner')
  async getSubscription(@Req() req: AuthenticatedTenantRequest) {
    const tenantId = this._getTenantId(req);

    const [billingInfoRes, weeklyTokens, allTiers] = await Promise.all([
      lastValueFrom(this._tenantService.getTenantBillingInfo({ tenant_id: tenantId })).catch(
        (err) => {
          this._logger.warn(`Could not get billing info via gRPC: ${err.message}`);
          return {
            tenant_id: tenantId,
            tier: 'starter',
            paddle_customer_id: '',
            paddle_subscription_id: '',
            subscription_status: 'active',
            subscription_cancel_at: '',
          };
        },
      ),
      this._redisService.getWeeklyTokenUsage(tenantId).catch(() => 0),
      this._redisService.getCachedAllTierConfigs(),
    ]);

    const tier = billingInfoRes.tier || 'starter';
    const tierConfig = await this._redisService.getCachedTierConfig(tier);

    const usage = {
      weekly_tokens: weeklyTokens || 0,
    };

    return {
      message: 'Tenant subscription details retrieved successfully',
      data: {
        tenant_id: tenantId,
        tier,
        status: billingInfoRes.subscription_status || 'active',
        paddle_customer_id: billingInfoRes.paddle_customer_id || null,
        paddle_subscription_id: billingInfoRes.paddle_subscription_id || null,
        subscription_cancel_at: billingInfoRes.subscription_cancel_at || null,
        tier_config: tierConfig,
        usage,
        all_tiers: allTiers,
      },
    };
  }

  @SkipThrottle()
  @Post(API_ROUTES.TENANT.BILLING.WEBHOOK)
  @UseGuards(PaddleWebhookGuard)
  @UsePipes(ZodValidationPipe)
  @HttpCode(HttpStatus.OK)
  async handlePaddleWebhook(@Body() dto: PaddleWebhookDto) {
    this._logger.log(
      `Forwarding webhook event to identity-tenant: ${dto.event_type} (${dto.event_id})`,
    );

    const result = await lastValueFrom(
      this._tenantService.processPaddleWebhook({
        event_id: dto.event_id,
        event_type: dto.event_type,
        occurred_at: dto.occurred_at || new Date().toISOString(),
        data_json: JSON.stringify(dto.data),
      }),
    );

    return result;
  }

  @Post(API_ROUTES.TENANT.BILLING.CHECKOUT)
  @UseGuards(TenantAuthGuard, RolesGuard)
  @Roles('tenant_owner')
  @UsePipes(ZodValidationPipe)
  @HttpCode(HttpStatus.OK)
  async createCheckout(@Req() req: AuthenticatedTenantRequest, @Body() body: CreateCheckoutDto) {
    const tenantId = this._getTenantId(req);
    const response = await lastValueFrom(
      this._tenantService.createPaddleCheckout({
        tenant_id: tenantId,
        plan: body.plan,
      }),
    );

    if (!response.success) {
      throw new BadRequestException(response.message || 'Failed to initialize Paddle checkout');
    }

    return {
      message: response.message || 'Checkout transaction initialized successfully',
      data: {
        transaction_id: response.transaction_id || '',
        action: response.action || 'checkout',
        tier: response.tier || body.plan,
      },
    };
  }

  @Post(API_ROUTES.TENANT.BILLING.CANCEL)
  @UseGuards(TenantAuthGuard, RolesGuard)
  @Roles('tenant_owner')
  @UsePipes(ZodValidationPipe)
  @HttpCode(HttpStatus.OK)
  async cancelSubscription(
    @Req() req: AuthenticatedTenantRequest,
    @Body() body: CancelSubscriptionDto,
  ) {
    const tenantId = this._getTenantId(req);
    const response = await lastValueFrom(
      this._tenantService.cancelPaddleSubscription({
        tenant_id: tenantId,
        cancel_immediately: Boolean(body?.cancel_immediately),
      }),
    );

    if (!response.success) {
      throw new BadRequestException(response.message || 'Failed to cancel Paddle subscription');
    }

    return {
      message: response.message,
      data: {
        subscription_status: response.subscription_status,
        effective_at: response.effective_at || null,
        tier: response.tier,
      },
    };
  }
}
