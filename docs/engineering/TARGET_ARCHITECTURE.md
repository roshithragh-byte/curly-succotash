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

## 3. Provider Adapter Contract (REV-01)

Every provider implements a uniform `ProviderAdapter` contract with explicit operations, normalized errors, provider-level capabilities, and model-level capabilities (never inferred from model name strings):

```typescript
export type ProviderId = 'nvidia' | 'openrouter' | 'huggingface';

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
  message: string; // Redacted, user-safe message without secrets or raw auth headers
  provider: ProviderId;
  httpStatus?: number;
  retryable: boolean;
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
  readonly capabilities: ProviderCapabilities;
  validateConfig(apiKey: string, baseUrl?: string): { valid: boolean; error?: NormalizedError };
  listModels(apiKey?: string, signal?: AbortSignal): Promise<{
    models: ModelInfo[];
    live: boolean;
    error?: NormalizedError;
  }>;
  chat(request: ChatRequest, apiKey: string): Promise<ChatResponse>;
}
```

### Provider-Specific Notes
- **NVIDIA NIM (`nvidia.ts`):** Retains `https://integrate.api.nvidia.com/v1`, `NVIDIA_API_KEY` / `NGC_API_KEY`, and fallback catalog, adding timeout/abort and normalized errors.
- **OpenRouter (`openrouter.ts`):** Uses `https://openrouter.ai/api/v1`, `OPENROUTER_API_KEY`, preserves exact `vendor/model` IDs (and optional `:variant` suffixes), supports `/models` discovery with real `context_length` and `architecture.modality` metadata, and surfaces usage metrics when returned.
- **Hugging Face (`huggingface.ts`):** Uses `HF_TOKEN` / `HUGGINGFACE_API_KEY` against the supported Hugging Face Inference Providers / Router chat-completions endpoint (`https://router.huggingface.co/v1` or task-checked endpoint), explicitly verifying task compatibility (`conversational` / chat-completions) rather than assuming every HF model supports chat completions.

---

## 4. End-to-End Cancellation Architecture (REV-02)

Cancellation spans four layers, with explicit handling of host/SDK uncertainties:

1. **UI Layer (`app.ts`):** Tracks an active `requestId` (UUID/monotonic ID) and local `AbortController` when a request is in flight. Clicking **Cancel** aborts the UI wait state immediately, prevents duplicate submissions, and signals cancellation to the server.
2. **MCP Request Lifecycle (Host/SDK Uncertainty):** It is currently **unverified** whether `@modelcontextprotocol/ext-apps` (`v2.0.4`) and the Google Antigravity host propagate `notifications/cancelled` when the iframe aborts or cancels `app.callServerTool()`. Do not assume host propagation.
   - **Primary mechanism:** Honor MCP server-handler `extra.signal` (from `@modelcontextprotocol/sdk`) if the host sends `notifications/cancelled`.
   - **Explicit fallback:** Expose an app-only `btw_cancel` tool (`{ requestId }`) that aborts the server's active `AbortController` for `requestId` regardless of host notification support.
3. **Server Orchestration (`server.ts`):** Maintains an in-memory `Map<string, AbortController>` keyed by `requestId`, combining `AbortSignal.any([timeoutSignal, mcpExtraSignal, manualCancelSignal])` (with cleanup in `finally`).
4. **Provider Fetch (`providers/*.ts`):** Passes the combined `AbortSignal` to `fetch(..., { signal })` and maps `AbortError` to `NormalizedError` (`code: 'cancelled'` for user abort, `'timeout'` for deadline expiry).

---

## 5. Credential Persistence Safeguards (REV-04)

`config/credentials.ts` enforces fail-closed local storage for `${dataDir}/config.json`:

1. **Symlink Rejection:** Before reading or writing, check `lstatSync` on `dataDir` and `config.json` (and open with `O_NOFOLLOW` where supported); reject if either is a symbolic link.
2. **Atomic Writes:** Create a temporary file in `dataDir` exclusively (`O_CREAT | O_EXCL | O_WRONLY` with `mode: 0o600`, e.g., `config.json.tmp.<pid>.<random>`), flush/close, and atomically `renameSync` over `config.json`. Clean up temp files on error.
3. **Existing-File Permissions:** Verify `statSync(configPath).mode & 0o777 === 0o600` on read/write; enforce `chmodSync(configPath, 0o600)` on write and fail closed (or refuse world/group-readable files) if permissions cannot be secured.
4. **Malformed Configuration:** Parse `config.json` strictly; if corrupted or non-object JSON, fail closed with a normalized `invalid_configuration` error without crashing the MCP server or overwriting the file silently.

---

## 6. Context, Session & Request Boundaries

- **Session:** Ephemeral by default; capped at a documented turn limit (e.g., 20 turns / 32 KB) with oldest-turn eviction before transmission.
- **Request:** Bounded by `AbortController` timeout (e.g., 60s default for chat, 5–10s for model discovery) and user-triggered cancellation.
- **Context:** Typed sources (`manual`, `workspace_snapshot`, `file_excerpt`, `log_snippet`) with visible source labels, pre-send preview, secret redaction, and deterministic byte budgets. No full-repository indexing.
