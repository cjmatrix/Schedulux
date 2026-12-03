import type { Metadata } from "@grpc/grpc-js";
import { Observable } from "rxjs";
export declare const protobufPackage = "tenant";
export interface TenantGoogleLoginRequest {
    id_token: string;
}
export interface TenantGetProfileRequest {
    tenant_id: string;
}
export interface TenantGetProfileResponse {
    tenant: TenantInfo | undefined;
}
export interface GetTenantByIdRequest {
    tenant_id: string;
}
export interface GetTenantByIdResponse {
    tenant: TenantInfo | undefined;
}
export interface RegisterRequest {
    business_name: string;
    full_name: string;
    email: string;
    password: string;
}
export interface RegisterResponse {
    tenant_id: string;
    message: string;
    verification_token: string;
}
export interface LoginRequest {
    email: string;
    password: string;
}
export interface TenantInfo {
    tenant_id: string;
    business_name: string;
    contact_email: string;
    tier: string;
    status: string;
    paddle_customer_id?: string | undefined;
    paddle_subscription_id?: string | undefined;
    subscription_status?: string | undefined;
    weekly_token_limit?: number | undefined;
    weekly_token_usage?: number | undefined;
    weekly_token_remaining?: number | undefined;
}
export interface ListTenantsRequest {
    page: number;
    limit: number;
    search?: string | undefined;
    tier?: string | undefined;
    status?: string | undefined;
    tenant_ids: string[];
}
export interface TenantStats {
    total: number;
    active: number;
    suspended: number;
}
export interface ListTenantsResponse {
    tenants: TenantInfo[];
    total_count: number;
    stats?: TenantStats | undefined;
}
export interface SuspendTenantRequest {
    tenant_id: string;
}
export interface SuspendTenantResponse {
    message: string;
    tenant: TenantInfo | undefined;
}
export interface LoginResponse {
    message: string;
    tenant: TenantInfo | undefined;
    access_token: string;
    refresh_token: string;
}
export interface VerifyEmailRequest {
    token: string;
}
export interface VerifyEmailResponse {
    message: string;
    tenant_id: string;
}
export interface LogoutRequest {
    refresh_token: string;
}
export interface LogoutResponse {
    message: string;
}
export interface RefreshTokenRequest {
    refresh_token: string;
}
export interface RefreshTokenResponse {
    message: string;
    access_token: string;
    refresh_token: string;
}
export interface ForgotPasswordRequest {
    email: string;
}
export interface ForgotPasswordResponse {
    message: string;
}
export interface ResetPasswordRequest {
    token: string;
    new_password: string;
}
export interface ResetPasswordResponse {
    message: string;
}
export interface UpdateTenantSubscriptionRequest {
    tenant_id: string;
    tier: string;
    subscription_status?: string | undefined;
}
export interface UpdateTenantSubscriptionResponse {
    success: boolean;
    message: string;
    tenant: TenantInfo | undefined;
}
export interface GetTenantBillingInfoRequest {
    tenant_id: string;
}
export interface GetTenantBillingInfoResponse {
    tenant_id: string;
    tier: string;
    paddle_customer_id: string;
    paddle_subscription_id: string;
    subscription_status: string;
    subscription_cancel_at?: string | undefined;
}
export interface PaddleWebhookRequest {
    event_id: string;
    event_type: string;
    occurred_at: string;
    data_json: string;
}
export interface PaddleWebhookResponse {
    success: boolean;
    message: string;
    event_type: string;
}
export interface CreatePaddleCheckoutRequest {
    tenant_id: string;
    plan: string;
}
export interface CreatePaddleCheckoutResponse {
    success: boolean;
    transaction_id: string;
    message: string;
    action?: string | undefined;
    tier?: string | undefined;
}
export interface CancelPaddleSubscriptionRequest {
    tenant_id: string;
    cancel_immediately?: boolean | undefined;
}
export interface CancelPaddleSubscriptionResponse {
    success: boolean;
    message: string;
    subscription_status: string;
    effective_at?: string | undefined;
    tier: string;
}
export declare const TENANT_PACKAGE_NAME = "tenant";
export interface TenantAuthServiceClient {
    register(request: RegisterRequest, metadata?: Metadata): Observable<RegisterResponse>;
    login(request: LoginRequest, metadata?: Metadata): Observable<LoginResponse>;
    googleLogin(request: TenantGoogleLoginRequest, metadata?: Metadata): Observable<LoginResponse>;
    verifyEmail(request: VerifyEmailRequest, metadata?: Metadata): Observable<VerifyEmailResponse>;
    logout(request: LogoutRequest, metadata?: Metadata): Observable<LogoutResponse>;
    refreshToken(request: RefreshTokenRequest, metadata?: Metadata): Observable<RefreshTokenResponse>;
    getProfile(request: TenantGetProfileRequest, metadata?: Metadata): Observable<TenantGetProfileResponse>;
    forgotPassword(request: ForgotPasswordRequest, metadata?: Metadata): Observable<ForgotPasswordResponse>;
    resetPassword(request: ResetPasswordRequest, metadata?: Metadata): Observable<ResetPasswordResponse>;
}
export interface TenantAuthServiceController {
    register(request: RegisterRequest, metadata?: Metadata): Promise<RegisterResponse> | Observable<RegisterResponse> | RegisterResponse;
    login(request: LoginRequest, metadata?: Metadata): Promise<LoginResponse> | Observable<LoginResponse> | LoginResponse;
    googleLogin(request: TenantGoogleLoginRequest, metadata?: Metadata): Promise<LoginResponse> | Observable<LoginResponse> | LoginResponse;
    verifyEmail(request: VerifyEmailRequest, metadata?: Metadata): Promise<VerifyEmailResponse> | Observable<VerifyEmailResponse> | VerifyEmailResponse;
    logout(request: LogoutRequest, metadata?: Metadata): Promise<LogoutResponse> | Observable<LogoutResponse> | LogoutResponse;
    refreshToken(request: RefreshTokenRequest, metadata?: Metadata): Promise<RefreshTokenResponse> | Observable<RefreshTokenResponse> | RefreshTokenResponse;
    getProfile(request: TenantGetProfileRequest, metadata?: Metadata): Promise<TenantGetProfileResponse> | Observable<TenantGetProfileResponse> | TenantGetProfileResponse;
    forgotPassword(request: ForgotPasswordRequest, metadata?: Metadata): Promise<ForgotPasswordResponse> | Observable<ForgotPasswordResponse> | ForgotPasswordResponse;
    resetPassword(request: ResetPasswordRequest, metadata?: Metadata): Promise<ResetPasswordResponse> | Observable<ResetPasswordResponse> | ResetPasswordResponse;
}
export declare function TenantAuthServiceControllerMethods(): (constructor: Function) => void;
export declare const TENANT_AUTH_SERVICE_NAME = "TenantAuthService";
export interface TenantServiceClient {
    listTenants(request: ListTenantsRequest, metadata?: Metadata): Observable<ListTenantsResponse>;
    getTenantById(request: GetTenantByIdRequest, metadata?: Metadata): Observable<GetTenantByIdResponse>;
    suspendTenant(request: SuspendTenantRequest, metadata?: Metadata): Observable<SuspendTenantResponse>;
    updateTenantSubscription(request: UpdateTenantSubscriptionRequest, metadata?: Metadata): Observable<UpdateTenantSubscriptionResponse>;
    getTenantBillingInfo(request: GetTenantBillingInfoRequest, metadata?: Metadata): Observable<GetTenantBillingInfoResponse>;
    processPaddleWebhook(request: PaddleWebhookRequest, metadata?: Metadata): Observable<PaddleWebhookResponse>;
    createPaddleCheckout(request: CreatePaddleCheckoutRequest, metadata?: Metadata): Observable<CreatePaddleCheckoutResponse>;
    cancelPaddleSubscription(request: CancelPaddleSubscriptionRequest, metadata?: Metadata): Observable<CancelPaddleSubscriptionResponse>;
}
export interface TenantServiceController {
    listTenants(request: ListTenantsRequest, metadata?: Metadata): Promise<ListTenantsResponse> | Observable<ListTenantsResponse> | ListTenantsResponse;
    getTenantById(request: GetTenantByIdRequest, metadata?: Metadata): Promise<GetTenantByIdResponse> | Observable<GetTenantByIdResponse> | GetTenantByIdResponse;
    suspendTenant(request: SuspendTenantRequest, metadata?: Metadata): Promise<SuspendTenantResponse> | Observable<SuspendTenantResponse> | SuspendTenantResponse;
    updateTenantSubscription(request: UpdateTenantSubscriptionRequest, metadata?: Metadata): Promise<UpdateTenantSubscriptionResponse> | Observable<UpdateTenantSubscriptionResponse> | UpdateTenantSubscriptionResponse;
    getTenantBillingInfo(request: GetTenantBillingInfoRequest, metadata?: Metadata): Promise<GetTenantBillingInfoResponse> | Observable<GetTenantBillingInfoResponse> | GetTenantBillingInfoResponse;
    processPaddleWebhook(request: PaddleWebhookRequest, metadata?: Metadata): Promise<PaddleWebhookResponse> | Observable<PaddleWebhookResponse> | PaddleWebhookResponse;
    createPaddleCheckout(request: CreatePaddleCheckoutRequest, metadata?: Metadata): Promise<CreatePaddleCheckoutResponse> | Observable<CreatePaddleCheckoutResponse> | CreatePaddleCheckoutResponse;
    cancelPaddleSubscription(request: CancelPaddleSubscriptionRequest, metadata?: Metadata): Promise<CancelPaddleSubscriptionResponse> | Observable<CancelPaddleSubscriptionResponse> | CancelPaddleSubscriptionResponse;
}
export declare function TenantServiceControllerMethods(): (constructor: Function) => void;
export declare const TENANT_SERVICE_NAME = "TenantService";
//# sourceMappingURL=tenant.d.ts.map