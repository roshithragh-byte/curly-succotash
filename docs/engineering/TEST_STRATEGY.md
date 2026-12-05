# Test Strategy — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Current Baseline:** Zero automated tests (`plugin/package.json` `test` script exits `1`).

---

## 1. Guiding Principles

- **Deterministic by default:** Default `npm test` must make zero live network calls and require zero paid API keys.
- **TDD for behavior changes:** Write failing tests for each Phase 1–4 defect or feature before implementing the fix.
- **Lightweight tooling:** Prefer Node.js built-in `node:test` and `node:assert/strict` (available on Node `v26.13.0`) to avoid heavy test framework bloat.
- **Separation of concerns:** Keep test files under `plugin/test/` and QA reports under `docs/engineering/`, separate from `plugin/src/` and `plugin/dist/`.

---

## 2. Test Layers

| Layer | Scope | Target |
| --- | --- | --- |
| **Unit Tests** | Credential storage (atomic writes, `0o600`, symlink rejection, malformed JSON) & redaction, SSRF URL policy, Markdown renderer, context redaction/budgeting, path validation, session history bounding. | `plugin/test/unit/` |
| **Provider Contract Tests** | Mocked `fetch()` tests verifying `nvidia`, `openrouter`, and `huggingface` adapters for success, HTTP 4xx/5xx, 429 rate limits, malformed JSON, timeouts, and `AbortSignal` cancellation. | `plugin/test/providers/` |
| **MCP Server Integration Tests** | Direct tool handler / MCP protocol tests for `open_btw`, `btw_list_models`, `btw_ask`, `btw_cancel`, `btw_set_key`, `btw_workspace_snapshot`, verifying `visibility: ['app']` isolation and normalized errors. | `plugin/test/integration/` |
| **UI & Promotion Contract Tests** | DOM/state tests for `app.ts` (XSS payloads, optimistic vs confirmed `Send to main chat`, retry/cancel state, preset selection). | `plugin/test/ui/` |
| **Opt-in Live Smoke Tests** | Manual/env-gated (`BTW_LIVE_TESTS=1`) smoke checks against real NVIDIA NIM, OpenRouter, and Hugging Face endpoints. Never run in default `npm test`. | `plugin/test/smoke/` |
| **Antigravity Runtime QA (Phase 5)** | Live verification in Google Antigravity (`aux_pane` & `global`), confirming isolation, theme/style variables, promotion, and failure modes. | `docs/engineering/QA_RUNTIME_REPORT.md` |

---

## 3. Quality Gates per Phase

- **Every Phase (1–6):** `npm run typecheck` (exit 0) + `npm test` (exit 0) + `node build.mjs` (exit 0).
- **Phase 5 Gate:** Live Antigravity runtime verification documented with reproducible steps and sanitized evidence.
