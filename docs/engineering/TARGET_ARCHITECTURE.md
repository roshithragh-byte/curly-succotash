# Target Architecture — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Governing Specs:** `BTW — Living Product & System Prompt` & `BTW — Antigravity Phased Implementation Prompt`

---

## 1. Design Goals & Compatibility Constraints

- **Preserve external contracts:** Keep resource URI `ui://btw/app.html`, tool `open_btw` (`com.google.antigravity/ui` `aux_pane` and `global` entrypoints), and app-only tool visibility (`visibility: ['app']`).
- **Incremental modularity:** Split `plugin/src/server.ts` and `plugin/src/app.ts` into focused TypeScript modules without adding heavy frameworks or autonomous agent capabilities.
- **Equal priority for OpenRouter & Hugging Face:** Phase 3 delivers both alongside existing NVIDIA NIM behind a single provider-neutral contract. Ollama and generic OpenAI-compatible endpoints remain optional/deferred; Kegel remains excluded until clarified.

---

## 2. Target Module Boundaries (`plugin/src/`)

```text
plugin/src/
├── server.ts                  # MCP server wiring, resource & tool registration
├── app.ts                     # MCP App UI orchestration & state
├── config/
│   ├── credentials.ts         # Per-provider key storage (0600), validation, redaction
│   └── policy.ts              # Endpoint allowlist, SSRF checks, payload/history limits
├── providers/
│   ├── types.ts               # ProviderAdapter, ModelInfo, ProviderCapabilities, NormalizedError
│   ├── registry.ts            # Provider lookup & explicit selection (no silent fallback)
│   ├── nvidia.ts              # NVIDIA NIM adapter (existing behavior preserved)
│   ├── openrouter.ts          # OpenRouter adapter (model IDs, routing metadata, usage)
│   └── huggingface.ts         # Hugging Face Inference Providers / task-aware adapter
├── context/
│   ├── types.ts               # Typed ContextSource (manual, snapshot, excerpt, log)
│   ├── snapshot.ts            # Bounded read-only git/workspace metadata
│   ├── redaction.ts           # Secret detection & scrubbing before transmission
│   └── budget.ts              # Deterministic byte/token truncation & provenance labels
└── ui/
    ├── markdown.ts            # Safe Markdown-to-DOM/HTML renderer (no raw HTML)
    └── state.ts               # Bounded ephemeral session, presets, favorites, retry/cancel
```

---

## 3. Provider Adapter Contract

Every provider implements a uniform contract with explicit capability declarations (never inferred from model name strings):

```typescript
export type ProviderId = 'nvidia' | 'openrouter' | 'huggingface';

export interface ProviderCapabilities {
  streaming: boolean;
  modelDiscovery: boolean;
  cancellation: boolean;
  usageMetrics: boolean;
  supportsSystemRole: boolean;
}

export interface ModelInfo {
  id: string;
  provider: ProviderId;
  displayName?: string;
  contextLength?: number;
  capabilities?: Partial<{
    chat: boolean;
    vision: boolean;
    tools: boolean;
    reasoning: boolean;
  }>;
  capabilitySource: 'provider_metadata' | 'fallback_catalog' | 'unknown';
}

export interface ChatRequest {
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
```

### Provider-Specific Notes
- **NVIDIA NIM (`nvidia.ts`):** Retains `https://integrate.api.nvidia.com/v1`, `NVIDIA_API_KEY` / `NGC_API_KEY`, and fallback catalog, adding timeout/abort and normalized errors.
- **OpenRouter (`openrouter.ts`):** Uses `https://openrouter.ai/api/v1`, `OPENROUTER_API_KEY`, preserves exact `vendor/model` IDs (and optional `:variant` suffixes), supports `/models` discovery with real `context_length` and `architecture.modality` metadata, and surfaces usage metrics when returned.
- **Hugging Face (`huggingface.ts`):** Uses `HF_TOKEN` / `HUGGINGFACE_API_KEY` against the supported Hugging Face Inference Providers / Router chat-completions endpoint (`https://router.huggingface.co/v1` or task-checked endpoint), explicitly verifying task compatibility (`conversational` / chat-completions) rather than assuming every HF model supports chat completions.

---

## 4. Context, Session & Request Boundaries

- **Session:** Ephemeral by default; capped at a documented turn limit (e.g., 20 turns / 32 KB) with oldest-turn eviction before transmission.
- **Request:** Bounded by `AbortController` timeout (e.g., 60s default for chat, 5–10s for model discovery) and user-triggered cancellation.
- **Context:** Typed sources (`manual`, `workspace_snapshot`, `file_excerpt`, `log_snippet`) with visible source labels, pre-send preview, secret redaction, and deterministic byte budgets. No full-repository indexing.
