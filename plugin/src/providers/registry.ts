import { createHuggingFaceAdapter } from './huggingface.ts';
import { makeNormalizedError } from './http.ts';
import { createNvidiaAdapter } from './nvidia.ts';
import { createOpenRouterAdapter } from './openrouter.ts';
import { ProviderAdapterError, type ProviderAdapter, type ProviderId } from './types.ts';

export interface ProviderRegistry {
  get(id: ProviderId): ProviderAdapter;
  list(): ProviderAdapter[];
}

export function createProviderRegistry(fetchImpl: typeof fetch = globalThis.fetch): ProviderRegistry {
  const adapters = new Map<ProviderId, ProviderAdapter>([
    ['nvidia', createNvidiaAdapter(fetchImpl)],
    ['openrouter', createOpenRouterAdapter(fetchImpl)],
    ['huggingface', createHuggingFaceAdapter(fetchImpl)],
  ]);

  return {
    get(id: ProviderId): ProviderAdapter {
      const adapter = adapters.get(id);
      if (!adapter) {
        throw new ProviderAdapterError(
          makeNormalizedError(
            id,
            'unsupported_capability',
            `Unsupported provider "${String(id)}".`,
            false
          )
        );
      }
      return adapter;
    },
    list(): ProviderAdapter[] {
      return Array.from(adapters.values());
    },
  };
}
