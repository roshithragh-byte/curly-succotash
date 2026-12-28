import type { ProviderId } from '../config/policy.ts';

export type { ProviderId };

export type NormalizedErrorCode =
  | 'missing_api_key'
  | 'invalid_api_key'
  | 'invalid_configuration'
  | 'rate_limited'
  | 'timeout'
  | 'cancelled'
  | 'provider_unavailable'
  | 'unsupported_capability'
  | 'invalid_request'
  | 'malformed_response'
  | 'network_error'
  | 'ssrf_blocked';

export interface NormalizedError {
  code: NormalizedErrorCode;
  message: string;
  provider: ProviderId;
  httpStatus?: number;
  retryable: boolean;
}

export class ProviderAdapterError extends Error {
  readonly normalized: NormalizedError;

  constructor(normalized: NormalizedError) {
    super(normalized.message);
    this.name = 'ProviderAdapterError';
    this.normalized = normalized;
  }
}

export interface ProviderCapabilities {
  streaming: boolean;
  modelDiscovery: boolean;
  cancellation: boolean;
  usageMetrics: boolean;
  supportsSystemRole: boolean;
}

export interface ModelCapabilities {
  chat: boolean;
  vision: boolean;
  tools: boolean;
  reasoning: boolean;
  streaming: boolean;
}

export interface ModelInfo {
  id: string;
  provider: ProviderId;
  displayName?: string;
  contextLength?: number;
  capabilities?: Partial<ModelCapabilities>;
  capabilitySource: 'provider_metadata' | 'fallback_catalog' | 'unknown';
}

export interface ChatRequest {
  requestId: string;
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface ChatResponse {
  answer: string;
  model: string;
  provider: ProviderId;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
  latencyMs: number;
}

export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly displayName: string;
  readonly defaultModel: string;
  readonly capabilities: ProviderCapabilities;
  validateConfig(apiKey: string, baseUrl?: string): { valid: boolean; error?: NormalizedError };
  listModels(
    apiKey?: string,
    signal?: AbortSignal
  ): Promise<{
    models: ModelInfo[];
    allModels?: string[];
    live: boolean;
    error?: NormalizedError;
  }>;
  chat(request: ChatRequest, apiKey: string): Promise<ChatResponse>;
}
