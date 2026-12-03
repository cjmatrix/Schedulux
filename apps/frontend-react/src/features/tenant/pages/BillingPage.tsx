import { initializePaddle, type Paddle } from '@paddle/paddle-js';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Cpu,
  CreditCard,
  ExternalLink,
  Loader2,
  type LucideIcon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ConfirmationModal } from '../../../components/ConfirmationModal';
import type { TierConfig } from '../api/billingApi';
import {
  useBillingConfig,
  useBillingSubscription,
  useCancelSubscription,
  useCreateCheckout,
  useInvalidateBilling,
} from '../hooks/useBilling';

interface PlanPresentation {
  price: string;
  period: string;
  badge?: string;
  isPopular?: boolean;
  defaultDescription: string;
}

interface PlanDefinition {
  key: string;
  name: string;
  price: string;
  period: string;
  badge?: string;
  isPopular?: boolean;
  description: string;
  agentLimit: string;
  features: string[];
}

const TIER_ORDER = ['starter', 'pro', 'business', 'enterprise'] as const;

const PLAN_PRESENTATION: Record<string, PlanPresentation> = {
  starter: {
    price: '$0',
    period: 'forever',
    badge: 'Free Tier',
    defaultDescription: 'Starter tier for individual operators and evaluation.',
  },
  pro: {
    price: '$29',
    period: 'per month',
    defaultDescription: 'Professional tier for growing businesses with multiple services.',
  },
  business: {
    price: '$79',
    period: 'per month',
    badge: 'Most Popular',
    isPopular: true,
    defaultDescription: 'High-capacity tier for established multi-location practices.',
  },
  enterprise: {
    price: '$199',
    period: 'per month',
    defaultDescription: 'Unlimited enterprise capability with bespoke rate limits.',
  },
};

const FALLBACK_TIERS: Record<string, TierConfig> = {
  starter: {
    tier: 'starter',
    name: 'Starter',
    max_agents: 1,
    max_services: 2,
    max_resources: 2,
    max_kb_docs: 3,
    max_kb_doc_size_mb: 5,
    weekly_token_limit: 100000,
    rate_limit_rpm: 60,
    weekly_crawl_limit: 5,
    status: 'active',
    description: PLAN_PRESENTATION.starter.defaultDescription,
  },
  pro: {
    tier: 'pro',
    name: 'Pro',
    max_agents: 2,
    max_services: 15,
    max_resources: 10,
    max_kb_docs: 10,
    max_kb_doc_size_mb: 25,
    weekly_token_limit: 500000,
    rate_limit_rpm: 120,
    weekly_crawl_limit: 5,
    status: 'active',
    description: PLAN_PRESENTATION.pro.defaultDescription,
  },
  business: {
    tier: 'business',
    name: 'Business',
    max_agents: 5,
    max_services: 30,
    max_resources: 30,
    max_kb_docs: 10,
    max_kb_doc_size_mb: 100,
    weekly_token_limit: 2500000,
    rate_limit_rpm: 300,
    weekly_crawl_limit: 5,
    status: 'active',
    description: PLAN_PRESENTATION.business.defaultDescription,
  },
  enterprise: {
    tier: 'enterprise',
    name: 'Enterprise',
    max_agents: 10,
    max_services: 50,
    max_resources: 50,
    max_kb_docs: 10,
    max_kb_doc_size_mb: 250,
    weekly_token_limit: 3000000,
    rate_limit_rpm: 1000,
    weekly_crawl_limit: 10,
    status: 'active',
    description: PLAN_PRESENTATION.enterprise.defaultDescription,
  },
};

function formatLimitValue(value: number): string {
  return value === -1 ? 'Unlimited' : value.toLocaleString();
}

function formatQuotaCount(value: number, singular: string, plural: string): string {
  if (value === -1) return `Unlimited ${plural}`;
  return `${value.toLocaleString()} ${value === 1 ? singular : plural}`;
}

function buildPlanFeatures(config: TierConfig): string[] {
  const features = [
    config.max_services === -1
      ? 'Unlimited Bookable Services'
      : `Up to ${formatQuotaCount(config.max_services, 'Bookable Service', 'Bookable Services')}`,
    config.max_resources === -1
      ? 'Unlimited Staff / Inventory Resources'
      : `Up to ${formatQuotaCount(config.max_resources, 'Staff / Inventory Resource', 'Staff / Inventory Resources')}`,
    `${formatQuotaCount(config.max_kb_docs, 'Knowledge Base Document', 'Knowledge Base Documents')} (${
      config.max_kb_doc_size_mb === -1
        ? 'Unlimited size'
        : `${config.max_kb_doc_size_mb} MB max each`
    })`,
    formatQuotaCount(config.weekly_token_limit, 'Weekly AI Token', 'Weekly AI Tokens'),
    config.rate_limit_rpm === -1
      ? 'Unlimited API Rate Limit'
      : `${config.rate_limit_rpm.toLocaleString()} Requests / Minute API Rate Limit`,
  ];

  if (typeof config.weekly_crawl_limit === 'number') {
    features.push(
      formatQuotaCount(config.weekly_crawl_limit, 'Weekly Website Crawl', 'Weekly Website Crawls'),
    );
  }

  return features;
}

function buildPlanDefinitions(allTiers?: Record<string, TierConfig>): PlanDefinition[] {
  const sourceTiers = allTiers && Object.keys(allTiers).length > 0 ? allTiers : FALLBACK_TIERS;
  const knownKeys = TIER_ORDER.filter((key) => Boolean(sourceTiers[key]));
  const extraKeys = Object.keys(sourceTiers).filter(
    (key) => !TIER_ORDER.includes(key as (typeof TIER_ORDER)[number]),
  );
  const orderedKeys = [...knownKeys, ...extraKeys];

  return orderedKeys.map((key) => {
    const config = sourceTiers[key];
    const meta = PLAN_PRESENTATION[key] || {
      price: 'Custom',
      period: 'per month',
      defaultDescription: '',
    };

    return {
      key,
      name: config.name || key,
      price: meta.price,
      period: meta.period,
      badge: meta.badge,
      isPopular: meta.isPopular,
      description: config.description || meta.defaultDescription,
      agentLimit:
        config.max_agents === -1
          ? 'Unlimited'
          : formatQuotaCount(config.max_agents, 'Agent', 'Agents'),
      features: buildPlanFeatures(config),
    };
  });
}

export default function BillingPage() {
  const { agentId: routeAgentId } = useParams<{ agentId?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentAgentId = routeAgentId || searchParams.get('agent_id') || undefined;
  const paymentSuccess = searchParams.get('payment') === 'success';

  const { data: subscription, isLoading: isSubLoading, refetch } = useBillingSubscription();
  const { data: paddleConfig } = useBillingConfig();
  const invalidateBilling = useInvalidateBilling();
  const createCheckoutMutation = useCreateCheckout();
  const cancelSubscriptionMutation = useCancelSubscription();

  const [paddleInstance, setPaddleInstance] = useState<Paddle | null>(null);
  const [loadingTier, setLoadingTier] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [pendingSwitchPlan, setPendingSwitchPlan] = useState<PlanDefinition | null>(null);
  const [showSuccessBanner, setShowSuccessBanner] = useState(paymentSuccess);
  const hasHandledSuccessRef = useRef(false);

  const paddleEnvironment = paddleConfig?.environment || 'sandbox';

  useEffect(() => {
    let isMounted = true;

    if (paddleInstance || !paddleConfig?.client_token) return;

    initializePaddle({
      environment: paddleEnvironment,
      token: paddleConfig.client_token,
    })
      .then((paddle) => {
        if (isMounted && paddle) {
          setPaddleInstance(paddle);
        }
      })
      .catch((err) => {
        console.warn('[Paddle.js] Initialization warning:', err);
      });

    return () => {
      isMounted = false;
    };
  }, [paddleConfig?.client_token, paddleEnvironment, paddleInstance]);

  useEffect(() => {
    if (paymentSuccess && !hasHandledSuccessRef.current) {
      hasHandledSuccessRef.current = true;
      setShowSuccessBanner(true);
      toast.success('Payment completed successfully! Subscription status updated.');
      invalidateBilling();

      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('payment');
      setSearchParams(nextParams, { replace: true });
    }
  }, [paymentSuccess, invalidateBilling, searchParams, setSearchParams]);

  const currentTier = (subscription?.tier || 'starter').toLowerCase();
  const subStatus = (subscription?.status || 'active').toLowerCase();
  const isCanceling = subStatus === 'canceling' || Boolean(subscription?.subscription_cancel_at);
  const hasActivePaddleSub = Boolean(
    subscription?.paddle_subscription_id && subStatus !== 'canceled',
  );
  const canCancelSubscription = currentTier !== 'starter' && hasActivePaddleSub && !isCanceling;

  const formattedCancelDate = useMemo(() => {
    if (!subscription?.subscription_cancel_at) return null;
    try {
      return new Date(subscription.subscription_cancel_at).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return subscription.subscription_cancel_at;
    }
  }, [subscription?.subscription_cancel_at]);

  const plans = useMemo(
    () => buildPlanDefinitions(subscription?.all_tiers),
    [subscription?.all_tiers],
  );
  const activeTierConfig = subscription?.tier_config;

  const handleConfirmCancelSubscription = async () => {
    try {
      const res = await cancelSubscriptionMutation.mutateAsync({});
      toast.success(res.message || 'Subscription auto-renewal canceled.');
      setShowCancelModal(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to cancel subscription';
      toast.error(msg);
    }
  };

  const executeCheckoutOrSwitch = async (plan: PlanDefinition) => {
    setLoadingTier(plan.key);

    try {
      const checkoutRes = await createCheckoutMutation.mutateAsync({ plan: plan.key });

      if (checkoutRes.action === 'updated') {
        toast.success(
          checkoutRes.message || `Subscription updated to ${plan.name} plan (prorated).`,
        );
        return;
      }

      const clientToken = paddleConfig?.client_token;
      if (!clientToken) {
        setShowGuide(true);
        toast.error(
          'Paddle Client Token is not yet configured. Please set PADDLE_CLIENT_TOKEN in the backend .env.',
          { duration: 6000 },
        );
        return;
      }

      let paddle = paddleInstance;
      if (!paddle) {
        const initialized = await initializePaddle({
          environment: paddleEnvironment,
          token: clientToken,
        });
        paddle = initialized ?? null;
        if (paddle) setPaddleInstance(paddle);
      }

      if (!paddle) {
        throw new Error('Unable to initialize Paddle SDK');
      }

      paddle.Checkout.open({
        transactionId: checkoutRes.transaction_id,
        settings: {
          displayMode: 'overlay',
          theme: 'light',
          successUrl: `${window.location.origin}/tenant/billing?payment=success`,
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to launch checkout';
      toast.error(msg);
    } finally {
      setLoadingTier(null);
    }
  };

  const handleConfirmPlanSwitch = async () => {
    if (!pendingSwitchPlan) return;
    await executeCheckoutOrSwitch(pendingSwitchPlan);
    setPendingSwitchPlan(null);
  };

  const handleCheckout = async (plan: PlanDefinition) => {
    if (plan.key === currentTier && !isCanceling) {
      toast.info(`You are currently on the ${plan.name} plan.`);
      return;
    }

    if (plan.key === 'starter') {
      if (canCancelSubscription) {
        setShowCancelModal(true);
      } else {
        toast.info('Starter is the free baseline plan.');
      }
      return;
    }

    if (hasActivePaddleSub) {
      setPendingSwitchPlan(plan);
      return;
    }

    await executeCheckoutOrSwitch(plan);
  };

  const renderMeter = (
    label: string,
    current: number,
    max: number,
    IconComponent: LucideIcon,
    unit = '',
  ) => {
    const isUnlimited = max === -1;
    const percentage = isUnlimited ? 20 : Math.min(100, Math.round((current / max) * 100));
    const isNearLimit = !isUnlimited && percentage >= 80;
    const isAtLimit = !isUnlimited && current >= max;

    return (
      <div className="bg-slate-50 rounded-xl p-4 border border-slate-200">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2 text-slate-700">
            <IconComponent className="w-4 h-4 text-blue-600" />
            <span className="text-xs font-semibold uppercase tracking-wider">{label}</span>
          </div>
          <span className="text-xs font-medium text-slate-500">
            {current.toLocaleString()} {unit} /{' '}
            {isUnlimited ? 'Unlimited' : `${max.toLocaleString()} ${unit}`}
          </span>
        </div>
        <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              isAtLimit ? 'bg-rose-500' : isNearLimit ? 'bg-amber-500' : 'bg-blue-600'
            }`}
            style={{ width: `${percentage}%` }}
          />
        </div>
        {isAtLimit && (
          <p className="mt-1 text-[11px] text-rose-500 font-medium">
            Limit reached. Upgrade plan to expand quota.
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto flex flex-col gap-6 sm:gap-8 font-sans">
      {/* Payment Success Alert */}
      {showSuccessBanner && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
            <div>
              <h4 className="text-sm font-semibold text-emerald-950">
                Paddle Subscription Successful!
              </h4>
              <p className="text-xs text-emerald-800">
                Your payment was received in Paddle Sandbox and workspace quotas have been upgraded.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
            <button
              type="button"
              onClick={() => refetch()}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowSuccessBanner(false)}
              className="text-xs text-emerald-700 hover:text-emerald-900 px-2 py-1 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 sm:pb-6 border-b border-slate-200">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <div className="p-1.5 sm:p-2 bg-indigo-50 text-indigo-600 rounded-lg shrink-0">
              <CreditCard className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <h1 className="text-lg sm:text-xl md:text-2xl font-bold tracking-tight text-slate-900">
              Subscription &amp; Billing
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
              Paddle Sandbox
            </span>
            {currentAgentId && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-medium bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                Agent: {currentAgentId.slice(-6)}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            Workspace quotas are pooled and shared across all AI agents in your account.
          </p>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap shrink-0 self-start sm:self-center">
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isSubLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl bg-slate-950 text-white hover:bg-black transition shadow-xs disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSubLoading ? 'animate-spin' : ''}`} />
            Sync Status
          </button>
        </div>
      </div>

      {/* Paddle Setup Help Accordion */}
      {showGuide && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-6 transition">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5 text-blue-900 font-semibold text-base">
              <Sparkles className="w-5 h-5 text-blue-600" />
              Paddle Sandbox Setup Checklist
            </div>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="text-xs font-medium text-blue-600 hover:underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <p className="text-xs text-blue-800 mt-1 mb-4">
            You already created products <code>S-pro</code>, <code>S-business</code>, and{' '}
            <code>S-enterprise</code> in your Paddle Sandbox. Follow these 3 simple steps to
            complete the live sandbox flow:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="bg-white p-4 rounded-xl border border-blue-200/60 shadow-xs">
              <span className="font-bold text-slate-900 block mb-1">1. Prices for Products</span>
              <p className="text-slate-600 leading-relaxed">
                Click into <code>S-pro</code>, <code>S-business</code>, and{' '}
                <code>S-enterprise</code> in{' '}
                <a
                  href="https://sandbox-vendors.paddle.com/products-v2"
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 underline inline-flex items-center gap-0.5"
                >
                  Products <ExternalLink className="w-3 h-3" />
                </a>
                . Click <strong>Add Price</strong> (e.g. $29/mo, $79/mo, $199/mo). Copy the Price
                IDs (<code>pri_...</code>) to your <code>.env</code>:
              </p>
              <pre className="mt-2 p-2 bg-slate-50 border border-slate-200 rounded font-mono text-[10px] text-slate-800 overflow-x-auto">
                PADDLE_PRICE_ID_PRO=pri_...{'\n'}
                PADDLE_PRICE_ID_BUSINESS=pri_...{'\n'}
                PADDLE_PRICE_ID_ENTERPRISE=pri_...
              </pre>
            </div>

            <div className="bg-white p-4 rounded-xl border border-blue-200/60 shadow-xs">
              <span className="font-bold text-slate-900 block mb-1">2. Client-Side Token</span>
              <p className="text-slate-600 leading-relaxed">
                In Paddle Sandbox, navigate to{' '}
                <strong>Developer Tools &rarr; Authentication</strong>. Generate a{' '}
                <strong>Client-side token</strong> (starts with <code>test_...</code>) so Paddle.js
                can display the overlay checkout modal:
              </p>
              <pre className="mt-2 p-2 bg-slate-50 border border-slate-200 rounded font-mono text-[10px] text-slate-800 overflow-x-auto">
                PADDLE_CLIENT_TOKEN=test_...
              </pre>
            </div>

            <div className="bg-white p-4 rounded-xl border border-blue-200/60 shadow-xs">
              <span className="font-bold text-slate-900 block mb-1">3. Webhook Notification</span>
              <p className="text-slate-600 leading-relaxed">
                Go to <strong>Developer Tools &rarr; Notifications</strong>. Click{' '}
                <strong>New destination</strong>. Set URL to:
                <br />
                <code className="text-blue-700 font-mono">
                  https://your-domain/api/v1/tenant/billing/webhook
                </code>
                <br />
                Copy the <strong>Webhook Secret Key</strong> (<code>pdl_ntfset_...</code>):
              </p>
              <pre className="mt-2 p-2 bg-slate-50 border border-slate-200 rounded font-mono text-[10px] text-slate-800 overflow-x-auto">
                PADDLE_WEBHOOK_SECRET=pdl_ntfset_...
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Current Subscription & Resource Quota Overview */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900 capitalize">{currentTier} Plan</h2>
                <span
                  className={`px-2 py-0.5 text-xs font-semibold rounded-full border capitalize ${
                    isCanceling
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : subStatus === 'past_due'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : subStatus === 'canceled'
                          ? 'bg-slate-100 text-slate-600 border-slate-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}
                >
                  {isCanceling ? 'Canceling at Period End' : subscription?.status || 'Active'}
                </span>
                {currentTier === 'starter' && (
                  <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                    Free Tier
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {subscription?.tier_config?.description ||
                  'Active workspace subscription and rate limit configuration.'}
              </p>
              {isCanceling && (
                <p className="text-xs font-medium text-amber-700 mt-1.5">
                  Auto-renewal is turned off. Your <span className="capitalize">{currentTier}</span>{' '}
                  quotas remain active
                  {formattedCancelDate
                    ? ` until ${formattedCancelDate}`
                    : ' until the end of this billing period'}
                  , then move to Starter.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
            <div>
              <span className="font-semibold text-slate-700 block">Workspace Rate Limit</span>
              <span>{subscription?.tier_config?.rate_limit_rpm || 60} RPM</span>
            </div>
            <div className="border-l border-slate-200 pl-4">
              <span className="font-semibold text-slate-700 block">Billing Method</span>
              <span>
                {subscription?.paddle_subscription_id
                  ? paddleEnvironment === 'production'
                    ? 'Paddle Billing'
                    : 'Paddle Sandbox'
                  : 'Default Workspace'}
              </span>
            </div>
            {canCancelSubscription && (
              <div className="border-l border-slate-200 pl-4">
                <button
                  type="button"
                  onClick={() => setShowCancelModal(true)}
                  disabled={cancelSubscriptionMutation.isPending}
                  className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold transition cursor-pointer disabled:opacity-50"
                >
                  Cancel Subscription
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Weekly Token Usage Overview */}
        <div className="pt-2 space-y-4">
          {renderMeter(
            'Weekly AI Token Quota',
            subscription?.usage?.weekly_tokens || 0,
            activeTierConfig?.weekly_token_limit ?? 100000,
            Cpu,
            'tokens',
          )}

          {activeTierConfig && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {[
                { label: 'AI Agents', value: formatLimitValue(activeTierConfig.max_agents) },
                { label: 'Services', value: formatLimitValue(activeTierConfig.max_services) },
                { label: 'Resources', value: formatLimitValue(activeTierConfig.max_resources) },
                {
                  label: 'KB Docs',
                  value:
                    activeTierConfig.max_kb_docs === -1
                      ? 'Unlimited'
                      : `${activeTierConfig.max_kb_docs.toLocaleString()} (${
                          activeTierConfig.max_kb_doc_size_mb === -1
                            ? 'Unlimited'
                            : `${activeTierConfig.max_kb_doc_size_mb} MB`
                        })`,
                },
                {
                  label: 'Weekly Crawls',
                  value:
                    typeof activeTierConfig.weekly_crawl_limit === 'number'
                      ? formatLimitValue(activeTierConfig.weekly_crawl_limit)
                      : '—',
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="bg-slate-50 rounded-xl px-3.5 py-2.5 border border-slate-200"
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
                    {item.label}
                  </span>
                  <span className="text-sm font-bold text-slate-900 mt-0.5 block">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Plan Cards Grid */}
      <div className="space-y-4">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Available Workspace Plans
          </h2>
          <p className="text-sm text-slate-500">
            Upgrade your workspace at any time to unlock additional AI agents, services, resources,
            and tokens.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 pt-4">
          {plans.map((plan) => {
            const isCurrent = currentTier === plan.key;
            const isCurrentNonCanceling = isCurrent && !isCanceling;
            const isStarterDowngrade = plan.key === 'starter' && canCancelSubscription;
            const isLoading = loadingTier === plan.key;

            return (
              <div
                key={plan.key}
                className={`relative rounded-3xl p-6 transition-all duration-300 flex flex-col justify-between bg-white ${
                  plan.isPopular
                    ? 'border-2 border-blue-600 shadow-xl shadow-blue-500/10 ring-1 ring-blue-600/20'
                    : 'border border-slate-200 shadow-sm hover:shadow-md hover:border-slate-300'
                }`}
              >
                {/* Popular Badge */}
                {plan.isPopular && (
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
                    <span className="px-3 py-1 text-[11px] font-bold tracking-wider uppercase rounded-full bg-blue-600 text-white shadow-md">
                      Most Popular
                    </span>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-lg font-bold text-slate-900">{plan.name}</h3>
                    {isCurrent && (
                      <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-slate-100 text-slate-800 border border-slate-300">
                        Current
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-500 min-h-[36px] mb-4 leading-relaxed">
                    {plan.description}
                  </p>

                  <div className="flex items-baseline gap-1 mb-6">
                    <span className="text-3xl font-extrabold text-slate-900">{plan.price}</span>
                    <span className="text-xs text-slate-500 font-medium">/{plan.period}</span>
                  </div>

                  {/* AI Agents Highlight */}
                  <div className="bg-slate-50 rounded-xl px-3.5 py-2.5 mb-6 flex justify-between items-center text-xs border border-slate-200/80">
                    <span className="font-medium text-slate-600">AI Agents:</span>
                    <span className="font-semibold text-slate-900">{plan.agentLimit}</span>
                  </div>

                  {/* Feature Checklist */}
                  <div className="space-y-2 mb-6">
                    <span className="text-xs font-semibold text-slate-900 block mb-2">
                      Included in {plan.name}:
                    </span>
                    {plan.features.map((feature) => (
                      <div key={feature} className="flex items-start gap-2 text-xs text-slate-600">
                        <Check className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                        <span>{feature}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Call-to-Action Button */}
                <button
                  type="button"
                  onClick={() => handleCheckout(plan)}
                  disabled={isCurrentNonCanceling || isLoading}
                  className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 shadow-xs cursor-pointer ${
                    isCurrentNonCanceling
                      ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                      : isStarterDowngrade
                        ? 'bg-white text-rose-700 border border-rose-200 hover:bg-rose-50 active:scale-98'
                        : plan.isPopular
                          ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-500/20 active:scale-98'
                          : 'bg-slate-950 hover:bg-black text-white active:scale-98'
                  }`}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {hasActivePaddleSub ? 'Updating Plan...' : 'Opening Paddle Checkout...'}
                    </>
                  ) : isCurrentNonCanceling ? (
                    'Current Plan'
                  ) : isCurrent && isCanceling ? (
                    <>
                      Resume {plan.name}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  ) : isStarterDowngrade ? (
                    'Downgrade to Starter'
                  ) : plan.key === 'starter' ? (
                    'Free Baseline'
                  ) : (
                    <>
                      {hasActivePaddleSub ? `Switch to ${plan.name}` : `Upgrade to ${plan.name}`}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Security & Paddle Compliance Footer */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 shadow-xs">
        <div className="flex items-center gap-3">
          <CreditCard className="w-5 h-5 text-slate-400 shrink-0" />
          <span>
            Payments are securely processed through{' '}
            <strong className="text-slate-800">Paddle Sandbox</strong>. All major credit cards,
            PayPal, and Apple Pay are supported.
          </span>
        </div>
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1 text-slate-600">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            PCI-DSS Level 1 Certified
          </span>
          <span className="flex items-center gap-1 text-slate-600">
            <Zap className="w-4 h-4 text-blue-600" />
            Instant Provisioning
          </span>
        </div>
      </div>

      <ConfirmationModal
        isOpen={showCancelModal}
        onClose={() => {
          if (!cancelSubscriptionMutation.isPending) setShowCancelModal(false);
        }}
        onConfirm={handleConfirmCancelSubscription}
        variant="warn"
        isLoading={cancelSubscriptionMutation.isPending}
        title="Cancel Subscription?"
        description={
          <>
            Your <span className="font-semibold capitalize">{currentTier}</span> subscription will
            stop auto-renewing via Paddle. You will keep full access until the end of your current
            billing period, after which your workspace will move to the free Starter plan.
          </>
        }
        confirmText="Cancel Auto-Renewal"
        cancelText="Keep Subscription"
      />

      <ConfirmationModal
        isOpen={Boolean(pendingSwitchPlan)}
        onClose={() => {
          if (!createCheckoutMutation.isPending) setPendingSwitchPlan(null);
        }}
        onConfirm={handleConfirmPlanSwitch}
        variant="confirm"
        isLoading={createCheckoutMutation.isPending}
        title={
          pendingSwitchPlan
            ? pendingSwitchPlan.key === currentTier && isCanceling
              ? `Resume ${pendingSwitchPlan.name} Subscription?`
              : `Switch to ${pendingSwitchPlan.name} Plan (${pendingSwitchPlan.price}/${pendingSwitchPlan.period})?`
            : ''
        }
        description={
          pendingSwitchPlan ? (
            pendingSwitchPlan.key === currentTier && isCanceling ? (
              <>
                This will cancel your scheduled downgrade and resume automatic monthly billing for
                the <span className="font-semibold">{pendingSwitchPlan.name}</span> plan using your
                saved Paddle payment method.
              </>
            ) : (
              <>
                Your active Paddle subscription will switch from{' '}
                <span className="font-semibold capitalize">{currentTier}</span> to{' '}
                <span className="font-semibold">{pendingSwitchPlan.name}</span>. Paddle will
                immediately charge or credit the prorated difference to your saved payment method.
              </>
            )
          ) : null
        }
        confirmText={
          pendingSwitchPlan?.key === currentTier && isCanceling
            ? 'Confirm & Resume'
            : 'Confirm & Switch Plan'
        }
        cancelText="Cancel"
      />

      <ConfirmationModal
        isOpen={Boolean(pendingSwitchPlan)}
        onClose={() => {
          if (!createCheckoutMutation.isPending) setPendingSwitchPlan(null);
        }}
        onConfirm={handleConfirmPlanSwitch}
        variant="confirm"
        isLoading={createCheckoutMutation.isPending}
        title={
          pendingSwitchPlan
            ? pendingSwitchPlan.key === currentTier && isCanceling
              ? `Resume ${pendingSwitchPlan.name} Subscription?`
              : `Switch to ${pendingSwitchPlan.name} Plan (${pendingSwitchPlan.price}/${pendingSwitchPlan.period})?`
            : ''
        }
        description={
          pendingSwitchPlan ? (
            pendingSwitchPlan.key === currentTier && isCanceling ? (
              <>
                This will cancel your scheduled downgrade and resume automatic monthly billing for the{' '}
                <span className="font-semibold">{pendingSwitchPlan.name}</span> plan using your saved
                Paddle payment method.
              </>
            ) : (
              <>
                Your active Paddle subscription will switch from{' '}
                <span className="font-semibold capitalize">{currentTier}</span> to{' '}
                <span className="font-semibold">{pendingSwitchPlan.name}</span>. Paddle will
                immediately charge or credit the prorated difference to your saved payment method.
              </>
            )
          ) : null
        }
        confirmText={
          pendingSwitchPlan?.key === currentTier && isCanceling
            ? 'Confirm & Resume'
            : 'Confirm & Switch Plan'
        }
        cancelText="Cancel"
      />
    </div>
  );
}
