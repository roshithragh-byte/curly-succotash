# Phase 3 Completion & EEP Pilot Evidence — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Phase:** Phase 3 — Provider Architecture and Integrations  
**Branch:** `docs/phase-0-baseline-review` (uncommitted local state)

---

## 1. Scope Delivered

1. **SSRF & Endpoint Allowlist (`plugin/src/config/policy.ts`):** Enforced HTTPS-only allowlisted endpoints for `nvidia` (`integrate.api.nvidia.com`), `openrouter` (`openrouter.ai`), and `huggingface` (`router.huggingface.co`, `huggingface.co`), blocking HTTP, embedded credentials, loopback, private/link-local IPs, and non-allowlisted hosts with `ssrf_blocked` before `fetch()`.
2. **Per-Provider Credentials (`plugin/src/config/credentials.ts`):** Extended atomic `O_EXCL` + `0o600` + symlink-safe `config.json` storage to support per-provider keys (`keys: { nvidia, openrouter, huggingface }`) while preserving backward compatibility with legacy `nvidiaApiKey`/`apiKey`.
3. **Provider Adapter Contract & Registry (`plugin/src/providers/`):**
   - `types.ts` & `http.ts`: `ProviderAdapter` (`validateConfig`, `listModels`, `chat`), `NormalizedError`, `ProviderCapabilities`, `ModelInfo`, and shared HTTP/error normalization with secret redaction.
   - `nvidia.ts`: Preserved NVIDIA NIM behavior, `NON_CHAT_PATTERNS`, and `FALLBACK_CHAT_MODELS` (`capabilitySource: 'unknown'` for live models, `'fallback_catalog'` for fallback).
   - `openrouter.ts`: Implemented OpenRouter at equal priority, preserving exact `vendor/model` (`:variant`) IDs, parsing `context_length`, `architecture.input_modalities`, `supported_parameters`, and `usage` metrics.
   - `huggingface.ts`: Implemented Hugging Face Inference Providers (`/v1`) at equal priority, filtering non-chat `pipeline_tag`/`task` entries and failing explicitly with `unsupported_capability` for non-chat models/errors.
   - `registry.ts`: Deterministic `createProviderRegistry()` with no silent failover or cross-provider switching.
4. **Server & UI Integration (`server.ts`, `ui/state.ts`, `app.ts`, `build.mjs`):** Added `provider` selection across `open_btw` (`providerStatus`), `btw_list_models`, `btw_ask`, `btw_set_key`, and `#provider-select` UI with per-provider key status and placeholders.

---

## 2. Acceptance Matrix (`AC-P3-01`–`AC-P3-06`)

| ID | Status | Evidence |
| --- | --- | --- |
| AC-P3-01 | **PASS** | `plugin/test/providers/providers.test.ts`: verifies `nvidia`, `openrouter`, and `huggingface` implement `ProviderAdapter` and unknown providers throw `unsupported_capability`. |
| AC-P3-02 | **PASS** | `providers.test.ts` & `mcp-server.test.ts`: NVIDIA NIM discovery, fallback, chat, and error normalization pass regression tests. |
| AC-P3-03 | **PASS** | `providers.test.ts`: OpenRouter preserves `:free` model IDs, parses `contextLength`/`vision`/`tools`, and returns `usage` metrics. |
| AC-P3-04 | **PASS** | `providers.test.ts`: Hugging Face filters non-chat `pipeline_tag` entries and fails with `unsupported_capability` (`retryable: false`). |
| AC-P3-05 | **PASS** | `providers.test.ts`: missing OpenRouter key fails closed (`missing_api_key`) without falling back to configured NVIDIA key; per-provider keys persist safely. |
| AC-P3-06 | **PASS** | `providers.test.ts`: `validateProviderEndpoint()` blocks HTTP, credentials, loopback/private/link-local IPs, and non-allowlisted hosts with `ssrf_blocked`. |

---

## 3. Verification Commands & Results

- `cd plugin && npm run typecheck` -> **PASS** (exit `0`, `tsc --noEmit`, 0 errors).
- `cd plugin && npm test` -> **PASS** (exit `0`, `node --test test/**/*.test.ts`: 40/40 passed, 0 failed, 0 skipped, `445.76ms`).
- `cd plugin && npm run build` -> **PASS** (exit `0`, `Built dist/server.cjs and dist/app.html`).

---

## 4. Risks & Unresolved Host Assumptions

- **Mocked Provider Boundaries:** All Phase 3 tests use deterministic mocked `fetch()` responses; live OpenRouter and Hugging Face Router API responses have not been smoke-tested against real endpoints yet.
- **Deferred Providers:** Ollama and generic OpenAI-compatible endpoints remain optional/deferred; Kegel remains excluded (`UNR-01`).
- **Host Runtime Assumptions:** Live Antigravity side-pane behavior (`#provider-select`, `app.sendMessage()`, `notifications/cancelled`, `${PLUGIN_DATA}`, `process.cwd()`) remains unverified until Phase 5.

---

## 5. EEP Pilot Process Evidence

- **Equal-Priority Adapter Design:** Delivered `openrouter.ts` and `huggingface.ts` alongside `nvidia.ts` behind one `ProviderAdapter` interface without duplicating HTTP error-mapping logic (`providers/http.ts`).
- **Backward-Compatible Contract Evolution:** Adding optional `provider`, `providerStatus`, and `allModels` fields preserved existing NVIDIA NIM callers while catching two `deepStrictEqual` baseline test assumptions that needed explicit updates.
