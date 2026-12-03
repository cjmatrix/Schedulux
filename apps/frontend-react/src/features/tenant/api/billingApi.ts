import { type ApiResponse, axiosClient } from '../../../api/axiosClient';

export interface TierConfig {
  tier: string;
  name: string;
  max_agents: number;
  max_services: number;
  max_resources: number;
  max_kb_docs: number;
  max_kb_doc_size_mb: number;
  weekly_token_limit: number;
  rate_limit_rpm: number;
  weekly_crawl_limit?: number;
  status: string;
  description?: string;
}

export interface SubscriptionUsage {
  weekly_tokens: number;
}

export interface SubscriptionDetails {
  tenant_id: string;
  tier: 'starter' | 'pro' | 'business' | 'enterprise';
  status: string;
  paddle_customer_id: string | null;
  paddle_subscription_id: string | null;
  subscription_cancel_at?: string | null;
  tier_config: TierConfig;
  usage: SubscriptionUsage;
  all_tiers: Record<string, TierConfig>;
}

export interface CreateCheckoutResult {
  transaction_id: string;
  action?: 'checkout' | 'updated' | 'error';
  tier?: string;
}

export interface CancelSubscriptionResult {
  subscription_status: string;
  effective_at: string | null;
  tier: string;
}

export interface PaddlePublicConfig {
  environment: 'sandbox' | 'production';
  client_token: string;
  prices: {
    pro: string;
    business: string;
    enterprise: string;
  };
}

export const billingApi = {
  getSubscription: async (): Promise<ApiResponse<SubscriptionDetails>> => {
    const response = await axiosClient.get<ApiResponse<SubscriptionDetails>>(
      '/api/v1/tenant/billing/subscription',
    );
    return response.data;
  },

  getConfig: async (): Promise<ApiResponse<PaddlePublicConfig>> => {
    const response = await axiosClient.get<ApiResponse<PaddlePublicConfig>>(
      '/api/v1/tenant/billing/config',
    );
    return response.data;
  },

  getPublicTiers: async (): Promise<ApiResponse<{ tiers: Record<string, TierConfig> }>> => {
    const response = await axiosClient.get<ApiResponse<{ tiers: Record<string, TierConfig> }>>(
      '/api/v1/tenant/billing/tiers',
    );
    return response.data;
  },

  createCheckout: async (plan: string): Promise<ApiResponse<CreateCheckoutResult>> => {
    const response = await axiosClient.post<ApiResponse<CreateCheckoutResult>>(
      '/api/v1/tenant/billing/checkout',
      { plan },
    );
    return response.data;
  },

  cancelSubscription: async (
    cancelImmediately = false,
  ): Promise<ApiResponse<CancelSubscriptionResult>> => {
    const response = await axiosClient.post<ApiResponse<CancelSubscriptionResult>>(
      '/api/v1/tenant/billing/cancel',
      { cancel_immediately: cancelImmediately },
    );
    return response.data;
  },
};
