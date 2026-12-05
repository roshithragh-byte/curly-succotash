# Acceptance Criteria — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Traceability:** Mapped to `BTW — Living Product & System Prompt` and `BTW — Antigravity Phased Implementation Prompt`.

---

## Phase 1 — Reliability, Security, and Test Foundation

| ID | Criterion | Verification Method |
| --- | --- | --- |
| AC-P1-01 | `npm test` executes a real automated test suite and exits `0` with zero skipped assertions. | Run `cd plugin && npm test`. |
| AC-P1-02 | `typecheck` runs cleanly (`tsc --noEmit`) with exit `0`. | Run `cd plugin && npm run typecheck`. |
| AC-P1-03 | `btw_ask` aborts hung upstream requests at the configured timeout and returns a normalized timeout error. | Unit/integration test with mock delayed `fetch()`. |
| AC-P1-04 | `history` and request payloads enforce documented turn and byte limits without crashing. | Unit tests with oversized history/context inputs. |
| AC-P1-05 | `btw_set_key` enforces `0o600` permissions even on existing `config.json`, rejects empty/whitespace keys, and errors never echo raw API keys. | Unit tests inspecting file mode and error strings. |
| AC-P1-06 | Markdown renderer escapes all HTML, blocks `javascript:`/`data:` links, and renders code blocks/inline code/bold safely. | Unit tests with XSS payloads. |
| AC-P1-07 | `Send to main chat` shows `Sent` only after `app.sendMessage()` resolves; rejection restores button and surfaces error. | UI/contract test with mocked `app.sendMessage()` rejection. |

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
