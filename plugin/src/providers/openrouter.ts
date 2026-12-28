import { MAX_PROVIDER_RESPONSE_BYTES } from '../config/limits.ts';
import { PROVIDER_ALLOWLIST, SsrfPolicyError, validateProviderEndpoint } from '../config/policy.ts';
import { extractErrorMessage, makeNormalizedError, mapProviderHttpError, readResponseTextBounded } from './http.ts';
import {
  ProviderAdapterError,
  type ChatRequest,
  type ChatResponse,
  type ModelInfo,
  type ProviderAdapter,
} from './types.ts';

export const DEFAULT_OPENROUTER_MODEL = 'openai/gpt-4o-mini';

export const FALLBACK_OPENROUTER_MODELS = [
  'openai/gpt-4o-mini',
  'anthropic/claude-3.5-haiku',
  'google/gemini-2.5-flash',
  'meta-llama/llama-3.3-70b-instruct:free',
  'qwen/qwen-2.5-72b-instruct',
];

interface OpenRouterModelEntry {
  id: string;
  name?: string;
  context_length?: number;
  architecture?: {
    modality?: string;
    input_modalities?: string[];
  };
  supported_parameters?: string[];
}

export function createOpenRouterAdapter(fetchImpl: typeof fetch = globalThis.fetch): ProviderAdapter {
  const baseUrl = PROVIDER_ALLOWLIST.openrouter.baseUrl;

  return {
    id: 'openrouter',
    displayName: 'OpenRouter',
    defaultModel: DEFAULT_OPENROUTER_MODEL,
    capabilities: {
      streaming: false,
      modelDiscovery: true,
      cancellation: true,
      usageMetrics: true,
      supportsSystemRole: true,
    },

    validateConfig(apiKey: string, overrideBaseUrl?: string) {
      if (!apiKey.trim()) {
        return {
          valid: false,
          error: makeNormalizedError(
            'openrouter',
            'missing_api_key',
            'No OpenRouter API key configured. Set OPENROUTER_API_KEY or save it in the Key panel.',
            false
          ),
        };
      }
      if (overrideBaseUrl) {
        try {
          validateProviderEndpoint('openrouter', overrideBaseUrl);
        } catch (err) {
          return {
            valid: false,
            error: makeNormalizedError(
              'openrouter',
              'ssrf_blocked',
              err instanceof SsrfPolicyError ? err.message : 'Disallowed endpoint URL.',
              false
            ),
          };
        }
      }
      return { valid: true };
    },

    async listModels(apiKey?: string, signal?: AbortSignal) {
      try {
        const url = validateProviderEndpoint('openrouter', `${baseUrl}/models`);
        const headers: Record<string, string> = {};
        if (apiKey?.trim()) {
          headers.Authorization = `Bearer ${apiKey.trim()}`;
        }
        const resp = await fetchImpl(url, { headers, signal, redirect: 'error' });
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        const data = (await resp.json()) as { data?: OpenRouterModelEntry[] };
        const entries = (data.data ?? [])
          .filter((m) => typeof m?.id === 'string' && m.id.length > 0)
          .sort((a, b) => a.id.localeCompare(b.id));

        const models: ModelInfo[] =
          entries.length > 0
            ? entries.map((m) => {
                const inputMods = m.architecture?.input_modalities ?? [];
                const modality = m.architecture?.modality ?? '';
                const hasVision = inputMods.includes('image') || modality.includes('image');
                const params = m.supported_parameters ?? [];
                return {
                  id: m.id,
                  provider: 'openrouter',
                  displayName: m.name,
                  ...(typeof m.context_length === 'number' ? { contextLength: m.context_length } : {}),
                  capabilities: {
                    chat: true,
                    vision: hasVision,
                    tools: params.includes('tools'),
                    reasoning: params.includes('reasoning') || params.includes('include_reasoning'),
                    streaming: true,
                  },
                  capabilitySource: 'provider_metadata',
                };
              })
            : FALLBACK_OPENROUTER_MODELS.map((id) => ({
                id,
                provider: 'openrouter',
                capabilitySource: 'fallback_catalog',
              }));

        return { models, live: entries.length > 0 };
      } catch {
        return {
          models: FALLBACK_OPENROUTER_MODELS.map((id) => ({
            id,
            provider: 'openrouter' as const,
            capabilitySource: 'fallback_catalog' as const,
          })),
          live: false,
        };
      }
    },

    async chat(request: ChatRequest, apiKey: string): Promise<ChatResponse> {
      const cfg = this.validateConfig(apiKey);
      if (!cfg.valid && cfg.error) {
        throw new ProviderAdapterError(cfg.error);
      }

      const modelId = request.model || DEFAULT_OPENROUTER_MODEL;
      const url = validateProviderEndpoint('openrouter', `${baseUrl}/chat/completions`);
      const started = Date.now();
      const resp = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'X-Title': 'Axiom',
        },
        body: JSON.stringify({
          model: modelId,
          messages: request.messages,
          temperature: request.temperature ?? 0.3,
          max_tokens: request.maxTokens ?? 2048,
        }),
        signal: request.signal,
        redirect: 'error',
      });

      const rawText = await readResponseTextBounded(resp, MAX_PROVIDER_RESPONSE_BYTES, 'openrouter');
      if (!resp.ok) {
        throw new ProviderAdapterError(
          mapProviderHttpError('openrouter', resp.status, extractErrorMessage(rawText, resp.status))
        );
      }

      type OpenRouterChatPayload = {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      let data: OpenRouterChatPayload | null = null;
      try {
        data = JSON.parse(rawText) as OpenRouterChatPayload;
      } catch {
        data = null;
      }

      if (!data || !Array.isArray(data.choices) || data.choices.length === 0) {
        throw new ProviderAdapterError(
          makeNormalizedError(
            'openrouter',
            'malformed_response',
            'OpenRouter returned malformed or empty completion payload.',
            true
          )
        );
      }

      const answer = (data.choices[0]?.message?.content || '').trim();
      if (!answer) {
        throw new ProviderAdapterError(
          makeNormalizedError(
            'openrouter',
            'malformed_response',
            'OpenRouter returned empty message content.',
            true
          )
        );
      }

      return {
        answer,
        model: data.model || modelId,
        provider: 'openrouter',
        ...(data.usage
          ? {
              usage: {
                promptTokens: data.usage.prompt_tokens,
                completionTokens: data.usage.completion_tokens,
                totalTokens: data.usage.total_tokens,
              },
            }
          : {}),
        latencyMs: Date.now() - started,
      };
    },
  };
}
