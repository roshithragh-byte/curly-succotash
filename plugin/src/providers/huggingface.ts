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

export const DEFAULT_HF_MODEL = 'Qwen/Qwen2.5-72B-Instruct';

export const FALLBACK_HF_MODELS = [
  'Qwen/Qwen2.5-72B-Instruct',
  'meta-llama/Llama-3.3-70B-Instruct',
  'mistralai/Mistral-Small-24B-Instruct-2501',
  'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B',
];

const NON_CHAT_HF_TASKS = new Set([
  'text-to-image',
  'image-to-image',
  'feature-extraction',
  'embeddings',
  'automatic-speech-recognition',
  'text-to-speech',
  'image-classification',
  'object-detection',
  'fill-mask',
  'sentence-similarity',
]);

interface HfModelEntry {
  id: string;
  pipeline_tag?: string;
  task?: string;
  architecture?: {
    input_modalities?: string[];
  };
}

export function isHfChatCompatible(entry: HfModelEntry): boolean {
  const tag = (entry.pipeline_tag || entry.task || '').toLowerCase();
  if (!tag) return true;
  return !NON_CHAT_HF_TASKS.has(tag);
}

export function createHuggingFaceAdapter(fetchImpl: typeof fetch = globalThis.fetch): ProviderAdapter {
  const baseUrl = PROVIDER_ALLOWLIST.huggingface.baseUrl;
  const knownIncompatibleModels = new Set<string>();

  return {
    id: 'huggingface',
    displayName: 'Hugging Face',
    defaultModel: DEFAULT_HF_MODEL,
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
            'huggingface',
            'missing_api_key',
            'No Hugging Face token configured. Set HF_TOKEN or save it in the Key panel.',
            false
          ),
        };
      }
      if (overrideBaseUrl) {
        try {
          validateProviderEndpoint('huggingface', overrideBaseUrl);
        } catch (err) {
          return {
            valid: false,
            error: makeNormalizedError(
              'huggingface',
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
        const url = validateProviderEndpoint('huggingface', `${baseUrl}/models`);
        const headers: Record<string, string> = {};
        if (apiKey?.trim()) {
          headers.Authorization = `Bearer ${apiKey.trim()}`;
        }
        const resp = await fetchImpl(url, { headers, signal, redirect: 'error' });
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        const data = (await resp.json()) as { data?: HfModelEntry[] };
        const entries = (data.data ?? [])
          .filter((m) => typeof m?.id === 'string' && m.id.length > 0)
          .sort((a, b) => a.id.localeCompare(b.id));

        const compatible: ModelInfo[] = [];
        for (const m of entries) {
          if (!isHfChatCompatible(m)) {
            knownIncompatibleModels.add(m.id);
            continue;
          }
          const inputMods = m.architecture?.input_modalities ?? [];
          compatible.push({
            id: m.id,
            provider: 'huggingface',
            capabilities: {
              chat: true,
              vision: inputMods.includes('image'),
            },
            capabilitySource: m.architecture || m.pipeline_tag || m.task ? 'provider_metadata' : 'unknown',
          });
        }

        const models =
          compatible.length > 0
            ? compatible
            : FALLBACK_HF_MODELS.map((id) => ({
                id,
                provider: 'huggingface' as const,
                capabilitySource: 'fallback_catalog' as const,
              }));

        return { models, live: compatible.length > 0 };
      } catch {
        return {
          models: FALLBACK_HF_MODELS.map((id) => ({
            id,
            provider: 'huggingface' as const,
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

      const modelId = request.model || DEFAULT_HF_MODEL;
      if (knownIncompatibleModels.has(modelId)) {
        throw new ProviderAdapterError(
          makeNormalizedError(
            'huggingface',
            'unsupported_capability',
            `Hugging Face model "${modelId}" does not support chat completions.`,
            false
          )
        );
      }

      const url = validateProviderEndpoint('huggingface', `${baseUrl}/chat/completions`);
      const started = Date.now();
      const resp = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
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

      const rawText = await readResponseTextBounded(resp, MAX_PROVIDER_RESPONSE_BYTES, 'huggingface');
      if (!resp.ok) {
        const detail = extractErrorMessage(rawText, resp.status);
        const lower = detail.toLowerCase();
        if (
          lower.includes('not a chat model') ||
          lower.includes('task not supported') ||
          lower.includes('does not support chat') ||
          lower.includes('conversational')
        ) {
          throw new ProviderAdapterError(
            makeNormalizedError('huggingface', 'unsupported_capability', detail, false, resp.status)
          );
        }
        throw new ProviderAdapterError(mapProviderHttpError('huggingface', resp.status, detail));
      }

      type HfChatPayload = {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      let data: HfChatPayload | null = null;
      try {
        data = JSON.parse(rawText) as HfChatPayload;
      } catch {
        data = null;
      }

      if (!data || !Array.isArray(data.choices) || data.choices.length === 0) {
        throw new ProviderAdapterError(
          makeNormalizedError(
            'huggingface',
            'malformed_response',
            'Hugging Face returned malformed or empty completion payload.',
            true
          )
        );
      }

      const answer = (data.choices[0]?.message?.content || '').trim();
      if (!answer) {
        throw new ProviderAdapterError(
          makeNormalizedError(
            'huggingface',
            'malformed_response',
            'Hugging Face returned empty message content.',
            true
          )
        );
      }

      return {
        answer,
        model: data.model || modelId,
        provider: 'huggingface',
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
