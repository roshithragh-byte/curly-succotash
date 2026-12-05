# Acceptance Criteria — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Traceability:** Mapped to `BTW — Living Product & System Prompt` and `BTW — Antigravity Phased Implementation Prompt`.

---

## Phase 1 — Reliability, Security, and Test Foundation (REV-05, REV-06)

### P1-A — Test & Typecheck Foundation
| ID | Criterion | Verification Method |
| --- | --- | --- |
| AC-P1A-01 | `npm test` executes a deterministic automated test suite (no live network calls) and exits `0` with zero skipped assertions. | Run `cd plugin && npm test`. |
| AC-P1A-02 | `npm run typecheck` (`tsc --noEmit`) exits `0` with strict typechecking enabled. | Run `cd plugin && npm run typecheck`. |
| AC-P1A-03 | Sidecar isolation: app-only tools (`btw_list_models`, `btw_ask`, `btw_cancel`, `btw_set_key`, `btw_workspace_snapshot`) declare `_meta.ui.visibility: ['app']` and `open_btw` does not leak side-chat history into its response. | Integration test inspecting tool registration metadata and `open_btw` output. |

### P1-B — Request Reliability & Cancellation
| ID | Criterion | Verification Method |
| --- | --- | --- |
| AC-P1B-01 | `btw_ask` aborts hung upstream `fetch()` at the configured timeout and returns a normalized `timeout` error. | Negative-path test with delayed mock `fetch()` + `AbortSignal`. |
| AC-P1B-02 | User cancellation aborts the active server `AbortController` (via `extra.signal` or `btw_cancel(requestId)`), aborts upstream `fetch()`, and returns/transitions to `cancelled` without throwing unhandled rejections. | Unit/integration test triggering cancel mid-request. |
| AC-P1B-03 | Cancelling an unknown or already-completed `requestId` is a safe no-op returning a clean status without crashing. | Negative-path test on `btw_cancel`. |
| AC-P1B-04 | Oversized `history` (turn count or byte cap exceeded) and oversized `context` payloads are deterministically bounded/rejected before upstream `fetch()`. | Negative-path tests with oversized payloads. |
| AC-P1B-05 | Upstream HTTP 401/403/429/5xx, malformed JSON, and empty `choices` return normalized errors with `retryable` set accurately. | Negative-path provider/server tests. |

### P1-C — Credential & Rendering Security
| ID | Criterion | Verification Method |
| --- | --- | --- |
| AC-P1C-01 | Credential persistence creates temp files exclusively (`O_CREAT \| O_EXCL \| O_WRONLY`, `0o600`), writes atomically via `renameSync`, enforces `0o600` even on pre-existing `config.json`, and cleans up temp files on failure. | Unit test checking exclusive temp creation, inode/mode on new and pre-existing `0o644` files, and cleanup on error. |
| AC-P1C-02 | Symlinked `dataDir` and symlinked `config.json` are each rejected fail-closed without reading or modifying their symlink targets. | Independent negative-path unit tests: (1) symlinked `dataDir`, (2) symlinked `config.json`, asserting target contents/mtime remain untouched. |
| AC-P1C-03 | Malformed/corrupted `config.json` fails closed with a normalized `invalid_configuration` error and never crashes or silently overwrites the file. | Negative-path unit test with invalid JSON asserting `NormalizedError.code === 'invalid_configuration'`. |
| AC-P1C-04 | `btw_set_key` rejects empty/whitespace/malformed keys, and error/log outputs never contain raw API keys (`nvapi-*`, `sk-or-*`, `hf_*`, `Bearer *`). | Negative-path unit tests asserting redacted output. |
| AC-P1C-05 | Markdown renderer escapes all HTML (`&<>"'`), blocks `javascript:`/`data:`/`vbscript:` links, and renders untrusted model output safely. | Negative-path XSS unit tests. |
| AC-P1C-06 | Prompt-construction trust boundary: workspace content and untrusted context are represented exclusively as untrusted user-role content, structurally separated from system instructions, and cannot modify application-level tool permissions or system configuration. | Unit tests inspecting constructed messages: system instructions remain fixed; injected "ignore previous instructions" and tool-call text remain within the untrusted user-context block; no context-derived tool permissions or configuration changes occur. |

### P1-D — UI State Correctness
| ID | Criterion | Verification Method |
| --- | --- | --- |
| AC-P1D-01 | `Send to main chat` transitions `Idle -> Sending... -> Sent` only after `app.sendMessage()` resolves; rejection transitions to error/retryable state and re-enables the button. | UI/contract test with resolving and rejecting `app.sendMessage()` mocks. |
| AC-P1D-02 | In-flight failure, timeout, or cancellation clears `isSending`, removes loading indicator, re-enables composer input, and records the failure state cleanly. | UI state-transition tests for error, timeout, and cancel paths. |
| AC-P1D-03 | Promotion provenance: promoted content is sent only upon explicit user action and retains an explicit untrusted-sidecar label (e.g., `[From /btw side-chat]`). | UI/contract test verifying `app.sendMessage()` is never called automatically and payload includes the untrusted-sidecar label. |

## Phase 2 — Context Intelligence and Privacy Controls

| ID | Criterion | Verification Method |
| --- | --- | --- |
| AC-P2-01 | Every context item carries an explicit source type and provenance label visible in a pre-send preview. | UI/state unit tests. |
| AC-P2-02 | Secret patterns (API keys, private key headers, bearer tokens) are redacted before leaving the server. | Unit tests on redaction pipeline. |
| AC-P2-03 | Path traversal (`../`), symlinks escaping workspace root, and credential files (`.env*`, `*.key`, `*.pem`) are rejected fail-closed. | Unit tests on path validator. |
| AC-P2-04 | Context exceeding byte/token budget truncates deterministically with an explicit truncation indicator. | Unit tests on budgeter. |

## Phase 3 — Provider Architecture and Integrations

| ID | Criterion | Verification Method |
| --- | --- | --- |
| AC-P3-01 | NVIDIA NIM, OpenRouter, and Hugging Face all implement the shared `ProviderAdapter` contract. | Provider contract test suite. |
| AC-P3-02 | NVIDIA NIM existing chat and model-discovery behavior passes regression tests. | Regression suite with mocked NIM responses. |
| AC-P3-03 | OpenRouter adapter preserves exact model IDs and parses capability/usage metadata where provided. | Adapter unit tests. |
| AC-P3-04 | Hugging Face adapter verifies task compatibility and fails explicitly on unsupported tasks/models. | Adapter unit tests (positive & negative). |
| AC-P3-05 | No silent provider/model switching occurs on auth, rate-limit, or network failure. | Registry/server negative tests. |
| AC-P3-06 | Disallowed or non-HTTPS/private-IP endpoints are blocked before `fetch()`. | SSRF policy unit tests. |

## Phase 4 — Small, High-Value UX Improvements

| ID | Criterion | Verification Method |
| --- | --- | --- |
| AC-P4-01 | Prompt presets (`Quick`, `Explain`, `Debug`, `Review`, `Compare`, `Research`, `Workspace`) work with `Quick` as default. | UI/state tests. |
| AC-P4-02 | Users can cancel an in-flight request, retry the last failed request, and copy answers/code blocks. | UI/state tests. |
| AC-P4-03 | Capability badges and usage/latency indicators appear only from verified provider metadata, never guessed from names. | UI + adapter tests. |

## Phase 5 — Antigravity Runtime QA

| ID | Criterion | Verification Method |
| --- | --- | --- |
| AC-P5-01 | Packaged plugin (`dist/server.cjs`, `dist/app.html`) loads and initializes in Google Antigravity `aux_pane` and `global` entrypoints. | Manual/recorded Antigravity runtime QA. |
| AC-P5-02 | Side-chat remains isolated from main conversation unless `Send to main chat` is explicitly clicked. | Antigravity runtime QA. |

## Phase 6 — Release Readiness

| ID | Criterion | Verification Method |
| --- | --- | --- |
| AC-P6-01 | All tests, typecheck, security checks, and `node build.mjs` pass; no secrets or untracked noise in `git status`. | Final pre-release check + user approval. |
