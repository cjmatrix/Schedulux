import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  CancelPaddleSubscriptionRequest,
  CancelPaddleSubscriptionResponse,
  CreatePaddleCheckoutRequest,
  CreatePaddleCheckoutResponse,
  GetTenantBillingInfoRequest,
  GetTenantBillingInfoResponse,
  PaddleWebhookRequest,
  PaddleWebhookResponse,
  UpdateTenantSubscriptionRequest,
  UpdateTenantSubscriptionResponse,
} from '@repo/proto/tenant';
import type { IBillingLedgerRepository } from '../interfaces/IBillingLedgerRepository.js';
import type { IBillingService } from '../interfaces/IBillingService.js';
import type { ICacheRepository } from '../interfaces/ICacheRepository.js';
import type { IEmailProducer } from '../interfaces/IEmailProducer.js';
import type { ITenantRepository } from '../interfaces/ITenantRepository.js';
import type { IUnitOfWork } from '../interfaces/IUnitOfWork.js';
import type { TenantTier } from '../model/Tenent.js';

interface PaddleEventItem {
  price?: {
    id?: string;
    product_id?: string;
  };
}

interface PaddleScheduledChange {
  action?: string;
  effective_at?: string | null;
}

interface PaddleEventData {
  id?: string;
  status?: string;
  customer_id?: string;
  scheduled_change?: PaddleScheduledChange | null;
  items?: PaddleEventItem[];
  custom_data?: {
    tenantId?: string;
    tenant_id?: string;
    tier?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

@Injectable()
export class BillingService implements IBillingService {
  private readonly _logger = new Logger(BillingService.name);

  constructor(
    @Inject('ITenantRepository') private readonly _tenantRepo: ITenantRepository,
    @Inject('ICacheRepository') private readonly _cacheRepo: ICacheRepository,
    @Inject(ConfigService) private readonly _configService: ConfigService,
    @Inject('IEmailProducer') private readonly _emailProducer?: IEmailProducer,
    @Inject('IBillingLedgerRepository')
    private readonly _billingLedgerRepo?: IBillingLedgerRepository,
    @Optional()
    @Inject('IUnitOfWork')
    private readonly _unitOfWork?: IUnitOfWork,
  ) {}

  private async _executeTransaction<T>(work: () => Promise<T>): Promise<T> {
    if (this._unitOfWork) {
      return this._unitOfWork.withTransaction(work);
    }
    return work();
  }

  private _extractAmountAndCurrency(data: PaddleEventData): { amount: number; currency: string } {
    let amount = 0;
    let currency = 'USD';

    const details = data.details as
      | { totals?: { total?: string | number; currency_code?: string } }
      | undefined;
    if (details?.totals) {
      if (details.totals.total !== undefined) {
        amount = Number(details.totals.total) || 0;
      }
      if (details.totals.currency_code) {
        currency = String(details.totals.currency_code);
      }
    }

    if (amount === 0 && Array.isArray(data.payments) && data.payments.length > 0) {
      const firstPayment = data.payments[0] as {
        amount?: string | number;
        currency_code?: string;
      };
      if (firstPayment?.amount !== undefined) {
        amount = Number(firstPayment.amount) || 0;
      }
      if (firstPayment?.currency_code) {
        currency = String(firstPayment.currency_code);
      }
    }

    return { amount, currency };
  }

  private _resolveTier(eventData: PaddleEventData): TenantTier | null {
    const firstItem = eventData.items?.[0];
    const priceId = firstItem?.price?.id;
    const productId = firstItem?.price?.product_id;

    const proPriceId = this._configService.get<string>('PADDLE_PRICE_ID_PRO');
    const businessPriceId = this._configService.get<string>('PADDLE_PRICE_ID_BUSINESS');
    const enterprisePriceId = this._configService.get<string>('PADDLE_PRICE_ID_ENTERPRISE');

    const proProductId = this._configService.get<string>('PADDLE_PRODUCT_ID_PRO');
    const businessProductId = this._configService.get<string>('PADDLE_PRODUCT_ID_BUSINESS');
    const enterpriseProductId = this._configService.get<string>('PADDLE_PRODUCT_ID_ENTERPRISE');

    if (
      (priceId && priceId === proPriceId) ||
      (productId && productId === proProductId)
    ) {
      return 'pro';
    }

    if (
      (priceId && priceId === businessPriceId) ||
      (productId && productId === businessProductId)
    ) {
      return 'business';
    }

    if (
      (priceId && priceId === enterprisePriceId) ||
      (productId && productId === enterpriseProductId)
    ) {
      return 'enterprise';
    }

    this._logger.error(
      `Unrecognized Paddle price/product ID in webhook item (priceId=${priceId || 'none'}, productId=${productId || 'none'})`,
    );
    return null;
  }

  private async _callPaddleApi<T>(
    path: string,
    method: 'GET' | 'POST' | 'PATCH',
    body?: Record<string, unknown>,
  ): Promise<{
    ok: boolean;
    status: number;
    data?: T;
    errorCode?: string;
    errorDetail: string;
  }> {
    const apiKey = this._configService.get<string>('PADDLE_API_KEY');
    if (!apiKey) {
      this._logger.error('PADDLE_API_KEY is not configured on the server');
      return {
        ok: false,
        status: 500,
        errorDetail: 'PADDLE_API_KEY is not configured on the server',
      };
    }

    const paddleEnvironment = this._configService.get<string>('PADDLE_ENVIRONMENT') || 'sandbox';
    const baseUrl =
      paddleEnvironment === 'production'
        ? 'https://api.paddle.com'
        : 'https://sandbox-api.paddle.com';

    try {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

      const responseData = (await response.json().catch(() => ({}))) as {
        data?: T;
        error?: { code?: string; message?: string; detail?: string };
      };

      const errorDetail =
        responseData.error?.detail || responseData.error?.message || response.statusText;

      return {
        ok: response.ok,
        status: response.status,
        data: responseData.data,
        errorCode: responseData.error?.code,
        errorDetail,
      };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Unknown network error';
      this._logger.error(`Exception while calling Paddle API (${method} ${path}): ${errMsg}`, err);
      return {
        ok: false,
        status: 502,
        errorDetail: `Failed to communicate with Paddle API: ${errMsg}`,
      };
    }
  }

  private _isStaleSubscriptionEvent(
    activeSubId: string | undefined | null,
    incomingSubId: string,
    eventType: string,
    tenantId: string,
  ): boolean {
    if (activeSubId && incomingSubId && activeSubId !== incomingSubId) {
      this._logger.warn(
        `Ignoring ${eventType} for stale subscription ${incomingSubId} (active subscription for ${tenantId} is ${activeSubId})`,
      );
      return true;
    }
    return false;
  }

  private async _cancelSupersededSubscription(oldSubId: string, newSubId: string): Promise<void> {
    this._logger.warn(
      `Canceling superseded subscription ${oldSubId} after newer subscription ${newSubId} became active`,
    );
    const res = await this._callPaddleApi(`/subscriptions/${oldSubId}/cancel`, 'POST', {
      effective_from: 'immediately',
    });
    if (!res.ok) {
      this._logger.error(
        `Failed to auto-cancel superseded subscription ${oldSubId}: ${res.errorDetail}`,
      );
    }
  }

  private async _findTenant(tenantId?: string, subscriptionId?: string, customerId?: string) {
    if (tenantId) {
      const found = await this._tenantRepo.findByTenantId(tenantId);
      if (found) return found;
    }
    if (subscriptionId) {
      const found = await this._tenantRepo.findByPaddleSubscriptionId(subscriptionId);
      if (found) return found;
    }
    if (customerId) {
      const found = await this._tenantRepo.findByPaddleCustomerId(customerId);
      if (found) return found;
    }
    return null;
  }

  async processPaddleWebhook(request: PaddleWebhookRequest): Promise<PaddleWebhookResponse> {
    const { event_type, event_id, data_json } = request;
    this._logger.log(`Processing Paddle webhook event: ${event_type} (${event_id})`);

    if (this._billingLedgerRepo && event_id) {
      const existingEvent = await this._billingLedgerRepo.findByEventId(event_id);
      if (existingEvent) {
        this._logger.warn(
          `Ignoring duplicate/replayed Paddle webhook event ${event_id} (${event_type})`,
        );
        return {
          success: true,
          message: `Event ${event_id} already processed`,
          event_type,
        };
      }
    }

    let data: PaddleEventData = {};
    try {
      data = JSON.parse(data_json || '{}');
    } catch (err) {
      this._logger.error(`Failed to parse Paddle event data_json for event ${event_id}`, err);
      return {
        success: false,
        message: 'Invalid JSON payload data',
        event_type,
      };
    }

    const tenantId = data.custom_data?.tenantId || data.custom_data?.tenant_id;
    const subscriptionId = data.id || '';
    const customerId = data.customer_id || '';
    const status = (data.status || 'active').toLowerCase();

    const tenant = await this._findTenant(tenantId, subscriptionId, customerId);

    if (!tenant) {
      this._logger.warn(
        `Webhook ${event_type}: Could not resolve tenant with id="${tenantId}", sub="${subscriptionId}", cust="${customerId}"`,
      );
      return {
        success: false,
        message: 'Tenant not found for webhook event',
        event_type,
      };
    }

    switch (event_type) {
      case 'subscription.created':
      case 'subscription.activated': {
        const tier = this._resolveTier(data);
        if (!tier) {
          return {
            success: false,
            message: 'Unrecognized Paddle price or product ID',
            event_type,
          };
        }
        const { amount, currency } = this._extractAmountAndCurrency(data);
        const previousSubId = tenant.paddle_subscription_id;
        const hadOtherActiveSub = Boolean(
          previousSubId &&
            subscriptionId &&
            previousSubId !== subscriptionId &&
            tenant.subscription_status !== 'canceled',
        );

        this._logger.log(
          `Activating subscription ${subscriptionId} for tenant ${tenant._id} at tier ${tier}`,
        );

        await this._executeTransaction(async () => {
          await this._tenantRepo.update(tenant._id, {
            tier,
            paddle_customer_id: customerId || tenant.paddle_customer_id,
            paddle_subscription_id: subscriptionId || tenant.paddle_subscription_id,
            subscription_status: status,
            subscription_cancel_at: null,
          });

          if (this._billingLedgerRepo) {
            await this._billingLedgerRepo.recordEntry({
              tenant_id: tenant._id,
              event_type,
              event_id,
              provider: 'paddle',
              amount,
              currency,
              tier,
              status: 'activated',
              paddle_customer_id: customerId || tenant.paddle_customer_id,
              paddle_subscription_id: subscriptionId || tenant.paddle_subscription_id,
              details: {
                subscription_status: status,
                items: data.items,
                custom_data: data.custom_data,
              },
            });
          }
        });

        await this._cacheRepo.set(`tenant:${tenant._id}:tier`, tier);

        if (hadOtherActiveSub && previousSubId) {
          void this._cancelSupersededSubscription(previousSubId, subscriptionId);
        }
        break;
      }

      case 'subscription.updated': {
        if (
          this._isStaleSubscriptionEvent(
            tenant.paddle_subscription_id,
            subscriptionId,
            event_type,
            tenant._id,
          )
        ) {
          break;
        }

        const isCanceled = status === 'canceled';
        const isCancelScheduled = !isCanceled && data.scheduled_change?.action === 'cancel';
        const resolvedTier = isCanceled ? 'starter' : this._resolveTier(data);
        if (!resolvedTier) {
          return {
            success: false,
            message: 'Unrecognized Paddle price or product ID',
            event_type,
          };
        }
        const effectiveTier = resolvedTier;
        const effectiveStatus = isCanceled ? 'canceled' : isCancelScheduled ? 'canceling' : status;
        const cancelAt = isCanceled
          ? null
          : isCancelScheduled && data.scheduled_change?.effective_at
            ? new Date(data.scheduled_change.effective_at)
            : isCancelScheduled
              ? tenant.subscription_cancel_at ?? null
              : null;
        const { amount, currency } = this._extractAmountAndCurrency(data);

        this._logger.log(
          `Updating subscription ${subscriptionId} for tenant ${tenant._id} to status ${effectiveStatus}, tier ${effectiveTier}`,
        );

        await this._executeTransaction(async () => {
          await this._tenantRepo.update(tenant._id, {
            tier: effectiveTier,
            paddle_customer_id: customerId || tenant.paddle_customer_id,
            paddle_subscription_id: subscriptionId || tenant.paddle_subscription_id,
            subscription_status: effectiveStatus,
            subscription_cancel_at: cancelAt,
          });

          if (this._billingLedgerRepo) {
            await this._billingLedgerRepo.recordEntry({
              tenant_id: tenant._id,
              event_type,
              event_id,
              provider: 'paddle',
              amount,
              currency,
              tier: effectiveTier,
              status: isCanceled ? 'canceled' : isCancelScheduled ? 'cancel_scheduled' : 'updated',
              paddle_customer_id: customerId || tenant.paddle_customer_id,
              paddle_subscription_id: subscriptionId || tenant.paddle_subscription_id,
              details: {
                subscription_status: effectiveStatus,
                scheduled_change: data.scheduled_change,
                items: data.items,
                custom_data: data.custom_data,
              },
            });
          }
        });

        await this._cacheRepo.set(`tenant:${tenant._id}:tier`, effectiveTier);
        break;
      }

      case 'subscription.canceled': {
        if (
          this._isStaleSubscriptionEvent(
            tenant.paddle_subscription_id,
            subscriptionId,
            event_type,
            tenant._id,
          )
        ) {
          break;
        }

        this._logger.log(
          `Subscription ${subscriptionId} canceled for tenant ${tenant._id}. Downgrading to starter`,
        );

        await this._executeTransaction(async () => {
          await this._tenantRepo.update(tenant._id, {
            tier: 'starter',
            subscription_status: 'canceled',
            subscription_cancel_at: null,
          });

          if (this._billingLedgerRepo) {
            await this._billingLedgerRepo.recordEntry({
              tenant_id: tenant._id,
              event_type,
              event_id,
              provider: 'paddle',
              amount: 0,
              tier: 'starter',
              status: 'canceled',
              paddle_customer_id: customerId || tenant.paddle_customer_id,
              paddle_subscription_id: subscriptionId || tenant.paddle_subscription_id,
              details: { subscription_status: 'canceled' },
            });
          }
        });

        await this._cacheRepo.set(`tenant:${tenant._id}:tier`, 'starter');
        break;
      }

      case 'subscription.past_due': {
        if (
          this._isStaleSubscriptionEvent(
            tenant.paddle_subscription_id,
            subscriptionId,
            event_type,
            tenant._id,
          )
        ) {
          break;
        }

        this._logger.warn(
          `Subscription ${subscriptionId} past due for tenant ${tenant._id}`,
        );

        await this._executeTransaction(async () => {
          await this._tenantRepo.update(tenant._id, {
            subscription_status: 'past_due',
          });

          if (this._billingLedgerRepo) {
            await this._billingLedgerRepo.recordEntry({
              tenant_id: tenant._id,
              event_type,
              event_id,
              provider: 'paddle',
              amount: 0,
              tier: tenant.tier,
              status: 'past_due',
              paddle_customer_id: customerId || tenant.paddle_customer_id,
              paddle_subscription_id: subscriptionId || tenant.paddle_subscription_id,
              details: { subscription_status: 'past_due' },
            });
          }
        });
        break;
      }

      case 'transaction.completed': {
        this._logger.log(
          `Paddle transaction completed for customer ${customerId}, tenant ${tenant._id}`,
        );
        const { amount, currency } = this._extractAmountAndCurrency(data);

        await this._executeTransaction(async () => {
          if (customerId && !tenant.paddle_customer_id) {
            await this._tenantRepo.update(tenant._id, {
              paddle_customer_id: customerId,
            });
          }

          if (this._billingLedgerRepo) {
            await this._billingLedgerRepo.recordEntry({
              tenant_id: tenant._id,
              event_type,
              event_id,
              provider: 'paddle',
              amount,
              currency,
              tier: tenant.tier,
              status: 'completed',
              paddle_customer_id: customerId || tenant.paddle_customer_id,
              paddle_subscription_id: subscriptionId || tenant.paddle_subscription_id,
              paddle_transaction_id: data.id || event_id,
              details: {
                details: data.details,
                payments: data.payments,
              },
            });
          }
        });
        break;
      }

      default: {
        this._logger.log(`Unhandled Paddle event type: ${event_type}`);
        break;
      }
    }

    return {
      success: true,
      message: `Event ${event_type} processed successfully`,
      event_type,
    };
  }

  async updateTenantSubscription(
    request: UpdateTenantSubscriptionRequest,
  ): Promise<UpdateTenantSubscriptionResponse> {
    const tenant = await this._tenantRepo.findByTenantId(request.tenant_id);

    if (!tenant) {
      throw new Error(`Tenant not found for id ${request.tenant_id}`);
    }

    const normalizedTier = (request.tier || tenant.tier || 'starter').toLowerCase() as TenantTier;
    const status = request.subscription_status || tenant.subscription_status || 'active';

    const updated = await this._executeTransaction(async () => {
      const up = await this._tenantRepo.update(tenant._id, {
        tier: normalizedTier,
        subscription_status: status,
      });
      if (!up) {
        throw new Error('Failed to update tenant subscription in database');
      }

      if (this._billingLedgerRepo) {
        await this._billingLedgerRepo.recordEntry({
          tenant_id: tenant._id,
          event_type: 'subscription.manual_updated',
          event_id: `evt_manual_sub_${tenant._id}_${Date.now()}`,
          provider: 'manual',
          amount: 0,
          tier: normalizedTier,
          status,
          paddle_customer_id: up.paddle_customer_id,
          paddle_subscription_id: up.paddle_subscription_id,
          details: {
            previous_tier: tenant.tier,
            new_tier: normalizedTier,
          },
        });
      }

      return up;
    });

    await this._cacheRepo.set(`tenant:${tenant._id}:tier`, normalizedTier);

    return {
      success: true,
      message: `Tenant subscription successfully updated to ${normalizedTier}`,
      tenant: {
        tenant_id: updated._id,
        business_name: updated.business_name,
        contact_email: updated.contact_email,
        tier: updated.tier,
        status: updated.status,
        paddle_customer_id: updated.paddle_customer_id || '',
        paddle_subscription_id: updated.paddle_subscription_id || '',
        subscription_status: updated.subscription_status || 'active',
      },
    };
  }

  async getTenantBillingInfo(
    request: GetTenantBillingInfoRequest,
  ): Promise<GetTenantBillingInfoResponse> {
    const tenant = await this._tenantRepo.findByTenantId(request.tenant_id);
    if (!tenant) {
      throw new Error(`Tenant not found for id ${request.tenant_id}`);
    }

    await this._cacheRepo.set(`tenant:${tenant._id}:tier`, tenant.tier || 'starter');

    return {
      tenant_id: tenant._id,
      tier: tenant.tier || 'starter',
      paddle_customer_id: tenant.paddle_customer_id || '',
      paddle_subscription_id: tenant.paddle_subscription_id || '',
      subscription_status: tenant.subscription_status || 'active',
      subscription_cancel_at: tenant.subscription_cancel_at
        ? new Date(tenant.subscription_cancel_at).toISOString()
        : undefined,
    };
  }

  async createPaddleCheckout(
    request: CreatePaddleCheckoutRequest,
  ): Promise<CreatePaddleCheckoutResponse> {
    const { tenant_id, plan } = request;

    if (!tenant_id) {
      return {
        success: false,
        transaction_id: '',
        message: 'Tenant ID is required',
      };
    }

    const normalizedPlan = (plan || '').toLowerCase().trim() as TenantTier;
    if (!['pro', 'business', 'enterprise'].includes(normalizedPlan)) {
      return {
        success: false,
        transaction_id: '',
        message: `Invalid plan "${plan}". Must be one of: pro, business, enterprise`,
      };
    }

    const priceEnvVar = `PADDLE_PRICE_ID_${normalizedPlan.toUpperCase()}`;
    const priceId = this._configService.get<string>(priceEnvVar);
    if (!priceId) {
      this._logger.error(`Paddle price ID is not configured for ${priceEnvVar}`);
      return {
        success: false,
        transaction_id: '',
        message: `Billing price for ${normalizedPlan} is not configured on the server. Please set ${priceEnvVar}.`,
      };
    }

    const tenant = await this._tenantRepo.findByTenantId(tenant_id);
    if (!tenant) {
      return {
        success: false,
        transaction_id: '',
        message: `Tenant not found for id ${tenant_id}`,
      };
    }

    const existingSubId = tenant.paddle_subscription_id?.trim() || '';
    const hasActiveSubscription = Boolean(
      existingSubId && tenant.subscription_status !== 'canceled',
    );
    const hasPendingCancel = Boolean(
      tenant.subscription_cancel_at || tenant.subscription_status === 'canceling',
    );

    
    if (hasActiveSubscription) {
      if (tenant.tier === normalizedPlan && !hasPendingCancel) {
        return {
          success: false,
          transaction_id: '',
          action: 'error',
          tier: normalizedPlan,
          message: `Workspace is already on the ${normalizedPlan} plan.`,
        };
      }

      const isSubCanceledOrMissing = (res: {
        status: number;
        errorCode?: string;
        errorDetail: string;
      }) =>
        res.status === 404 ||
        res.errorCode === 'subscription_locked_canceled' ||
        res.errorDetail.toLowerCase().includes('canceled');

      let latestStatus = 'active';
      let fallThroughToCheckout = false;

      
      if (hasPendingCancel) {
        this._logger.log(
          `Clearing scheduled cancellation for Paddle subscription ${existingSubId} (tenant ${tenant_id})`,
        );
        const clearRes = await this._callPaddleApi<{ id?: string; status?: string }>(
          `/subscriptions/${existingSubId}`,
          'PATCH',
          { scheduled_change: null },
        );

        if (!clearRes.ok) {
          if (isSubCanceledOrMissing(clearRes)) {
            fallThroughToCheckout = true;
          } else {
            this._logger.error(
              `Failed to clear scheduled cancellation for ${existingSubId}: ${clearRes.errorDetail}`,
            );
            return {
              success: false,
              transaction_id: '',
              action: 'error',
              message: `Paddle API error: ${clearRes.errorDetail}`,
            };
          }
        } else if (clearRes.data?.status) {
          latestStatus = clearRes.data.status.toLowerCase();
        }
      }

      if (!fallThroughToCheckout && tenant.tier !== normalizedPlan) {
        this._logger.log(
          `Updating active Paddle subscription ${existingSubId} for tenant ${tenant_id} to ${normalizedPlan} (${priceId})`,
        );

        const patchRes = await this._callPaddleApi<{ id?: string; status?: string }>(
          `/subscriptions/${existingSubId}`,
          'PATCH',
          {
            items: [{ price_id: priceId, quantity: 1 }],
            proration_billing_mode: 'prorated_immediately',
            on_payment_failure: 'prevent_change',
            custom_data: { tenant_id },
          },
        );

        if (!patchRes.ok) {
          if (isSubCanceledOrMissing(patchRes)) {
            fallThroughToCheckout = true;
          } else {
            this._logger.error(
              `Paddle subscription update failed for ${existingSubId}: ${patchRes.errorDetail}`,
            );
            return {
              success: false,
              transaction_id: '',
              action: 'error',
              message: `Paddle API error: ${patchRes.errorDetail}`,
            };
          }
        } else if (patchRes.data?.status) {
          latestStatus = patchRes.data.status.toLowerCase();
          if (latestStatus === 'past_due') {
            this._logger.warn(
              `Subscription ${existingSubId} payment past_due during switch to ${normalizedPlan}; refusing tier change.`,
            );
            return {
              success: false,
              transaction_id: '',
              action: 'error',
              message:
                'Payment for this plan change could not be completed. Please update your payment method and try again.',
            };
          }
        }
      }

      if (!fallThroughToCheckout) {
        await this._tenantRepo.update(tenant._id, {
          tier: normalizedPlan,
          subscription_status: latestStatus,
          subscription_cancel_at: null,
        });

        await this._cacheRepo.set(`tenant:${tenant._id}:tier`, normalizedPlan);

        return {
          success: true,
          transaction_id: '',
          action: 'updated',
          tier: normalizedPlan,
          message: hasPendingCancel
            ? tenant.tier === normalizedPlan
              ? `Subscription auto-renewal resumed on ${normalizedPlan} plan.`
              : `Subscription reactivated and updated to ${normalizedPlan}.`
            : `Plan switched from ${tenant.tier} to ${normalizedPlan} on your active subscription.`,
        };
      }

      this._logger.warn(
        `Existing subscription ${existingSubId} is canceled/missing in Paddle; creating fresh checkout for ${tenant_id}.`,
      );
    }

    const payload: Record<string, unknown> = {
      items: [
        {
          price_id: priceId,
          quantity: 1,
        },
      ],
      custom_data: {
        tenant_id,
      },
    };

    if (tenant.paddle_customer_id) {
      payload.customer_id = tenant.paddle_customer_id;
    }

    this._logger.log(
      `Creating Paddle transaction for tenant ${tenant_id}, plan ${normalizedPlan}, price ${priceId}`,
    );

    const txRes = await this._callPaddleApi<{ id?: string }>('/transactions', 'POST', payload);

    if (!txRes.ok || !txRes.data?.id) {
      this._logger.error(`Paddle transaction creation failed: ${txRes.errorDetail}`);
      return {
        success: false,
        transaction_id: '',
        action: 'error',
        message: `Paddle API error: ${txRes.errorDetail}`,
      };
    }

    this._logger.log(
      `Successfully generated Paddle transaction ${txRes.data.id} for tenant ${tenant_id}`,
    );

    return {
      success: true,
      transaction_id: txRes.data.id,
      action: 'checkout',
      tier: normalizedPlan,
      message: 'Paddle checkout transaction initialized successfully',
    };
  }

  async cancelPaddleSubscription(
    request: CancelPaddleSubscriptionRequest,
  ): Promise<CancelPaddleSubscriptionResponse> {
    const { tenant_id, cancel_immediately } = request;
    if (!tenant_id) {
      return {
        success: false,
        message: 'Tenant ID is required',
        subscription_status: 'active',
        tier: 'starter',
      };
    }

    const tenant = await this._tenantRepo.findByTenantId(tenant_id);
    if (!tenant) {
      return {
        success: false,
        message: `Tenant not found for id ${tenant_id}`,
        subscription_status: 'active',
        tier: 'starter',
      };
    }

    const subId = tenant.paddle_subscription_id?.trim() || '';
    if (!subId || tenant.subscription_status === 'canceled') {
      const currentTier = tenant.tier || 'starter';
      return {
        success: false,
        message:
          currentTier === 'starter'
            ? 'Workspace is already on the free Starter plan.'
            : 'No active Paddle subscription is linked to this workspace.',
        subscription_status: tenant.subscription_status || 'canceled',
        tier: currentTier,
      };
    }

    const effectiveFrom = cancel_immediately ? 'immediately' : 'next_billing_period';
    this._logger.log(
      `Canceling Paddle subscription ${subId} for tenant ${tenant_id} (effective_from=${effectiveFrom})`,
    );

    const cancelRes = await this._callPaddleApi<{
      id?: string;
      status?: string;
      scheduled_change?: PaddleScheduledChange | null;
    }>(`/subscriptions/${subId}/cancel`, 'POST', { effective_from: effectiveFrom });

    if (!cancelRes.ok) {
      this._logger.error(`Paddle cancel failed for ${subId}: ${cancelRes.errorDetail}`);
      return {
        success: false,
        message: `Paddle API error: ${cancelRes.errorDetail}`,
        subscription_status: tenant.subscription_status || 'active',
        tier: tenant.tier || 'starter',
      };
    }

    const remoteStatus = (cancelRes.data?.status || '').toLowerCase();
    const effectiveAt = cancelRes.data?.scheduled_change?.effective_at || undefined;
    const isCanceledNow = Boolean(cancel_immediately || remoteStatus === 'canceled');

    const nextTier: TenantTier = isCanceledNow ? 'starter' : tenant.tier || 'pro';
    const nextStatus = isCanceledNow ? 'canceled' : 'canceling';
    const nextCancelAt = !isCanceledNow && effectiveAt ? new Date(effectiveAt) : null;

   
    await this._tenantRepo.update(tenant._id, {
      tier: nextTier,
      subscription_status: nextStatus,
      subscription_cancel_at: nextCancelAt,
    });

    if (isCanceledNow) {
      await this._cacheRepo.set(`tenant:${tenant._id}:tier`, 'starter');
    }

    return {
      success: true,
      message: isCanceledNow
        ? 'Subscription canceled immediately. Workspace moved to the free Starter plan.'
        : effectiveAt
          ? `Auto-renewal canceled. Your ${tenant.tier} plan stays active until ${effectiveAt}.`
          : `Auto-renewal canceled. Your ${tenant.tier} plan will downgrade to Starter at the end of the billing period.`,
      subscription_status: nextStatus,
      effective_at: effectiveAt,
      tier: nextTier,
    };
  }
}
