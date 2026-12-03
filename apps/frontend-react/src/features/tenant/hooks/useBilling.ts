import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import {
  billingApi,
  type CancelSubscriptionResult,
  type CreateCheckoutResult,
  type PaddlePublicConfig,
  type SubscriptionDetails,
  type TierConfig,
} from '../api/billingApi';

export const BILLING_KEYS = {
  all: ['billing'] as const,
  subscription: () => ['billing', 'subscription'] as const,
  config: () => ['billing', 'config'] as const,
  tiers: () => ['billing', 'tiers'] as const,
};

export function useBillingSubscription() {
  return useQuery<SubscriptionDetails, Error>({
    queryKey: BILLING_KEYS.subscription(),
    queryFn: async () => {
      const res = await billingApi.getSubscription();
      return res.data;
    },
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useBillingConfig() {
  return useQuery<PaddlePublicConfig, Error>({
    queryKey: BILLING_KEYS.config(),
    queryFn: async () => {
      const res = await billingApi.getConfig();
      return res.data;
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function usePublicTiers() {
  return useQuery<Record<string, TierConfig>, Error>({
    queryKey: BILLING_KEYS.tiers(),
    queryFn: async () => {
      const res = await billingApi.getPublicTiers();
      return res.data.tiers;
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useInvalidateBilling() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    queryClient.invalidateQueries({ queryKey: BILLING_KEYS.subscription() });
  }, [queryClient]);
}

export function useCreateCheckout() {
  const queryClient = useQueryClient();
  return useMutation<CreateCheckoutResult & { message?: string }, Error, { plan: string }>({
    mutationFn: async ({ plan }) => {
      const res = await billingApi.createCheckout(plan);
      return { ...res.data, message: res.message };
    },
    onSuccess: (data) => {
      if (data.action === 'updated') {
        queryClient.invalidateQueries({ queryKey: BILLING_KEYS.subscription() });
      }
    },
  });
}

export function useCancelSubscription() {
  const queryClient = useQueryClient();
  return useMutation<
    CancelSubscriptionResult & { message?: string },
    Error,
    { cancelImmediately?: boolean } | undefined
  >({
    mutationFn: async (vars) => {
      const cancelImmediately = Boolean(vars?.cancelImmediately);
      const res = await billingApi.cancelSubscription(cancelImmediately);
      return { ...res.data, message: res.message };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BILLING_KEYS.subscription() });
    },
  });
}
