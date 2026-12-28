import { MAX_PROVIDER_RESPONSE_BYTES } from '../config/limits.ts';
import { PROVIDER_ALLOWLIST, SsrfPolicyError, validateProviderEndpoint } from '../config/policy.ts';
import { extractErrorMessage, makeNormalizedError, mapProviderHttpError, readResponseTextBounded } from './http.ts';
import { FALLBACK_CHAT_MODELS } from './nvidia-models.ts';
import {
  ProviderAdapterError,
  type ChatRequest,
  type ChatResponse,
  type ModelInfo,
  type ProviderAdapter,
} from './types.ts';

export { FALLBACK_CHAT_MODELS };

export const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

export const NON_CHAT_PATTERNS = [
  'embed',
  'retriever',
  'nvclip',
  'safety',
  'topic-control',
  'pii',
  'detector',
  'translate',
  'calibration',
];

export function isChatModel(id: string): boolean {
  const lower = id.toLowerCase();
  return !NON_CHAT_PATTERNS.some((p) => lower.includes(p));
}

export function createNvidiaAdapter(fetchImpl: typeof fetch = globalThis.fetch): ProviderAdapter {
  const baseUrl = PROVIDER_ALLOWLIST.nvidia.baseUrl;

  return {
    id: 'nvidia',
    displayName: 'NVIDIA NIM',
    defaultModel: DEFAULT_NVIDIA_MODEL,
    capabilities: {
      streaming: false,
      modelDiscovery: true,
      cancellation: true,
      usageMetrics: false,
      supportsSystemRole: true,
    },

    validateConfig(apiKey: string, overrideBaseUrl?: string) {
      if (!apiKey.trim()) {
        return {
          valid: false,
          error: makeNormalizedError(
            'nvidia',
            'missing_api_key',
            'No NVIDIA API key configured. Get a free key at build.nvidia.com, then set NVIDIA_API_KEY or paste it in the Key panel above.',
            false
          ),
        };
      }
      if (overrideBaseUrl) {
        try {
          validateProviderEndpoint('nvidia', overrideBaseUrl);
        } catch (err) {
          return {
            valid: false,
            error: makeNormalizedError(
              'nvidia',
              'ssrf_blocked',
              err instanceof SsrfPolicyError ? err.message : 'Disallowed endpoint URL.',
              false
            ),
          };
        }
      }
      return { valid: true };
    },

    async listModels(_apiKey?: string, signal?: AbortSignal) {
      try {
        const url = validateProviderEndpoint('nvidia', `${baseUrl}/models`);
        const resp = await fetchImpl(url, { signal, redirect: 'error' });
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        const data = (await resp.json()) as { data?: Array<{ id: string }> };
        const ids = (data.data ?? []).map((m) => m.id).sort();
        const chatIds = ids.filter(isChatModel);
        const models: ModelInfo[] = (chatIds.length > 0 ? chatIds : FALLBACK_CHAT_MODELS).map((id) => ({
          id,
          provider: 'nvidia',
          capabilitySource: chatIds.length > 0 ? 'unknown' : 'fallback_catalog',
        }));
        return { models, allModels: ids, live: true };
      } catch {
        return {
          models: FALLBACK_CHAT_MODELS.map((id) => ({
            id,
            provider: 'nvidia' as const,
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

      const url = validateProviderEndpoint('nvidia', `${baseUrl}/chat/completions`);
      const started = Date.now();
      const resp = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: request.model || DEFAULT_NVIDIA_MODEL,
          messages: request.messages,
          temperature: request.temperature ?? 0.3,
          max_tokens: request.maxTokens ?? 2048,
        }),
        signal: request.signal,
        redirect: 'error',
      });

      const rawText = await readResponseTextBounded(resp, MAX_PROVIDER_RESPONSE_BYTES, 'nvidia');
      if (!resp.ok) {
        throw new ProviderAdapterError(
          mapProviderHttpError('nvidia', resp.status, extractErrorMessage(rawText, resp.status))
        );
      }

      type NvidiaChatPayload = {
        choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      };
      let data: NvidiaChatPayload | null = null;
      try {
        data = JSON.parse(rawText) as NvidiaChatPayload;
      } catch {
        data = null;
      }

      if (!data || !Array.isArray(data.choices) || data.choices.length === 0) {
        throw new ProviderAdapterError(
          makeNormalizedError(
            'nvidia',
            'malformed_response',
            'Provider returned malformed or empty completion payload.',
            true
          )
        );
      }

      const msg = data.choices[0]?.message;
      const answer = (msg?.content || msg?.reasoning_content || '').trim();
      if (!answer) {
        throw new ProviderAdapterError(
          makeNormalizedError(
            'nvidia',
            'malformed_response',
            'Provider returned an empty message content.',
            true
          )
        );
      }

      return {
        answer,
        model: request.model || DEFAULT_NVIDIA_MODEL,
        provider: 'nvidia',
        latencyMs: Date.now() - started,
      };
    },
  };
}
