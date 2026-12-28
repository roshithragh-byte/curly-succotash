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

---

## Acceptance Criteria Reconciliation Addendum (2026-12-29)

*Historical criteria above (`2026-12-05`) are preserved verbatim. This addendum distinguishes three evidence tiers:*
1. **Published baseline (`publication/axiom-v1` @ `e4e6fbb39e45ebc9202aa6ef432faa13b2ce839d`, evidence on `origin/evidence/axiom-project-intelligence` @ `eb399cd3…`):** `57/57` tests, `tsc --noEmit` exit `0`, reproducible `build` x2 (`server.cjs` `c3425659…`, `app.html` `7c0e9571…`).
2. **Local uncommitted corrective batch (working tree on top of `e4e6fbb3…`, locally rebuilt into `plugin/dist/`, uncommitted):** P1-01 (`snapshot.ts` `modified_files` credential filtering), P1-02 (`provenance.ts` + `snapshot.ts`/`server.ts`), P2-01 (`budget.ts` delimiter escaping), P2-02 (`path-safety.ts` + `credentials.ts` `O_NONBLOCK`/`fstatSync`/bounded reads + 16 KiB boundary test), and Task B (external-transmission disclosure in `ui/state.ts`, `app.ts`, `README.md`) — `72/72` tests against rebuilt `dist/`, `tsc --noEmit` exit `0`, two consecutive reproducible builds (`server.cjs` `9683603be1fc5b1734ce4657f14118ef21aba7aad7be3be29d467bafa00e2df8` / `1429781` B, `app.html` `228aed38ef5aef70d2a8ef39deb1b60ece42077202a48197bb8771a52efe39d4` / `787755` B; byte-for-byte identical manifests). Verification evidence (`artifacts/local-corrective-batch-verification/verification-addendum.md`) is **locally generated and uncommitted — NOT commit-pinned**.
3. **Final verification still pending:** commit/publication and commit-pinned re-verification of the corrective batch, GitHub-hosted CI (not yet verified), live `aux_pane` QA, live OpenRouter inference, Hugging Face (externally blocked), and Phase 0 Tests C/E/F.

### Axiom Plugin Acceptance-Criteria Matrix (`AC-P1A-01` – `AC-P6-01`)

| ID | Status | Primary Evidence / Notes | Remaining Gap / Next Action |
| --- | --- | --- | --- |
| AC-P1A-01 | **Implemented** | Local `npm test` (`72/72`, exit `0`, 0 skipped); published baseline `57/57` on `e4e6fbb3…`. | Re-pin verification after committing corrective batch. |
| AC-P1A-02 | **Implemented** | `npm run typecheck` (`tsc --noEmit` `v7.0.2`, exit `0`). | Re-run after committing corrective batch. |
| AC-P1A-03 | **Implemented** | `mcp-server.test.ts`; note **6** app-only tools now (`btw_read_file_excerpt` added in Phase 2). | None (doc count reconciled here). |
| AC-P1B-01 | **Implemented** | `reliability.test.ts` (`AC-P1B-01` timeout mock fetch). | None. |
| AC-P1B-02 | **Implemented** | `reliability.test.ts` (`btw_cancel` + `extra.signal`). | Live host cancel QA pending. |
| AC-P1B-03 | **Implemented** | `reliability.test.ts` (`AC-P1B-03` no-op cancel). | None. |
| AC-P1B-04 | **Implemented** | `reliability.test.ts` (`boundHistory` + oversized caps; C3/C5). | None. |
| AC-P1B-05 | **Implemented** | `reliability.test.ts` (401/403/5xx/malformed/empty choices). | None. |
| AC-P1C-01 | **Implemented (superseded rule)** | `credentials.test.ts`; **superseded in Phase 5 P1:** pre-existing non-`0o600` `config.json` is now **rejected fail-closed** rather than chmod-repaired. | None. |
| AC-P1C-02 | **Implemented** | `credentials.test.ts` (symlinked `dataDir` & `config.json`); hardened locally with `O_NONBLOCK` + `fstatSync(fd)` (P2-02). | Commit (locally rebuilt into `plugin/dist/`, uncommitted). |
| AC-P1C-03 | **Implemented** | `credentials.test.ts` (`invalid_configuration`); local P2-02 adds `64 KiB` bounded read. | Commit (locally rebuilt into `plugin/dist/`, uncommitted). |
| AC-P1C-04 | **Implemented** | `credentials.test.ts`, `redaction.test.ts`, `external-transmission.test.ts`. | Pattern-based redaction remains best-effort. |
| AC-P1C-05 | **Implemented** | `markdown.test.ts` + C1 loading-card XSS test (`browser-layout.test.ts`). | None. |
| AC-P1C-06 | **Implemented** | `trust-boundary.test.ts`; local P2-01 escapes `<untrusted_context>` / `</untrusted_context>` variants in `budget.ts`. | User-typed `question` remains outside `<untrusted_context>`; commit (locally rebuilt, uncommitted). |
| AC-P1D-01 | **Implemented** | `state.test.ts` (`AC-P1D-01` promotion lifecycle). | Live `aux_pane` re-check pending reload. |
| AC-P1D-02 | **Implemented** | `state.test.ts` (`AC-P1D-02` error/timeout/cancel/clearSession). | Live `aux_pane` re-check pending reload. |
| AC-P1D-03 | **Implemented (rebranded)** | `state.test.ts`; provenance prefix updated from `[From /btw side-chat]` to **`[From Axiom]`**. | None (label reconciled here). |
| AC-P2-01 | **Implemented** | `context.test.ts`; local P1-02 adds `cwd_provenance` / `cwd_host_verified` to `WorkspaceSnapshot`. | UI badge for `cwd_provenance` not yet rendered in `app.ts`. |
| AC-P2-02 | **Implemented** | `context.test.ts`, `redaction.test.ts`, `external-transmission.test.ts`. | Best-effort pattern matching (non-exhaustive). |
| AC-P2-03 | **Implemented** | `context.test.ts`, `file-read-hardening.test.ts`; local P1-01 filters `modified_files` via `isExcludedCredentialPath()`; local P2-02 adds `O_NONBLOCK`, `fstatSync(fd)` `dev`/`ino`, and bounded reads. | Residual parent-directory TOCTOU (Node.js limitation without `openat2`); commit (locally rebuilt, uncommitted). |
| AC-P2-04 | **Implemented** | `context.test.ts` (`assembleContextBudget` + `16 KiB` / `16 KiB + 1` boundary test in `file-read-hardening.test.ts`). | Commit (locally rebuilt into `plugin/dist/`, uncommitted). |
| AC-P3-01 | **Implemented** | `providers.test.ts` (`ProviderAdapter` contract). | None. |
| AC-P3-02 | **Implemented** | `providers.test.ts`, `mcp-server.test.ts`; prior user-verified live NIM check (`PHASE_5_EVALUATION_REPORT.md` §8). | Re-verify after App reload. |
| AC-P3-03 | **Implemented** | `providers.test.ts`, `external-transmission.test.ts` (mocked). | **OpenRouter live inference: UNVERIFIED**. |
| AC-P3-04 | **Implemented** | `providers.test.ts` (mocked). | **Hugging Face live inference: EXTERNALLY BLOCKED**. |
| AC-P3-05 | **Implemented** | `providers.test.ts` (no silent failover). | None. |
| AC-P3-06 | **Implemented** | `providers.test.ts` (`validateProviderEndpoint` + `redirect: 'error'`). | None. |
| AC-P4-01 | **Implemented** | `state.test.ts` (all 7 presets, `quick` default). | None. |
| AC-P4-02 | **Implemented** | `state.test.ts` (cancel/retry), `browser-layout.test.ts` (mock host). | Live `aux_pane` copy-code & keyboard shortcuts pending. |
| AC-P4-03 | **Implemented** | `state.test.ts` (`capabilitySource === 'provider_metadata'`). | None. |
| AC-P5-01 | **Partially Implemented (superseded entrypoint)** | **`global` entrypoint removed** in Phase 5 §7 (`aux_pane` only); 3 Playwright mock-host suites pass. | **Live `aux_pane` visual QA of latest build: UNVERIFIED** (pending App reload). |
| AC-P5-02 | **Implemented (automated + prior manual)** | App-only tool visibility (`mcp-server.test.ts`); prior user-verified promotion (`PHASE_5_EVALUATION_REPORT.md` §8). | Re-verify on reloaded latest build. |
| AC-P6-01 | **Partially Implemented** | Baseline published on `publication/axiom-v1` (`e4e6fbb3…`, `57/57`); local corrective batch rebuilt reproducibly (`72/72`, uncommitted). | Commit/publish corrective batch, re-pin verification, complete live QA. |

### Project Intelligence Scope Separation (`AXIOM-PRJ-ARCH-002`)

Approved specifications **`AXIOM-PRJ-ARCH-002`**, **`PRJ-01`–`PRJ-12`**, and **`PRJ-AC-01`–`PRJ-AC-20`** are maintained externally in **Notion** (not mirrored in this repository) and remain **strictly separate** from the published Axiom plugin:

- **Project Intelligence `PRJ` Phase 1:** **NOT IMPLEMENTED**.
- Adding the pure provenance model/resolver (`plugin/src/context/provenance.ts`, P1-02) does **not** implement workspace discovery, permanent lifecycle hooks, a project registry, Active/Pinned UI selection, specification reconciliation, or project-scoped continuity.
- **Phase 0 live diagnostic status** (recorded on `origin/evidence/axiom-project-intelligence` @ `958a4596…` / `eb399cd3…`):
  - **Tests A & B:** **Verified** (temporary diagnostic executed & cleaned up).
  - **Tests C (same-session workspace switch), E (multi-root workspace), F (restart persistence):** **UNVERIFIED**.
  - **`aux_pane` host context:** Receives no owning `conversationId` or `workspacePaths`; manual project selection will be required whenever host context is unavailable or ambiguous.

### Security, Privacy & Deferred Findings Status (Reconciled 2026-12-29)

- **Locally addressed (rebuilt into `plugin/dist/` reproducibly, uncommitted):**
  - `snapshot.ts` `modified_files` credential filtering (**P1-01**).
  - `</untrusted_context>` / `<untrusted_context>` delimiter escaping in `budget.ts` (**P2-01**).
  - `O_NONBLOCK` + `fstatSync(fd)` (`isFile()`, `dev`/`ino`, `0o600` in `credentials.ts`) + bounded reads (**P2-02**).
  - External-transmission disclosure in `README.md`, `ui/state.ts`, and `app.ts` (**Task B**).
- **Still OPEN (deferred informational / architectural limitations):**
  - `state.ts` cross-provider `keyError` guard & `selected: undefined` toggle behavior; `http.ts` JSON error non-string typing/truncation; stale `"Key panel"` strings in provider error messages; `snapshotBtn` missing `catch` handler; `unavailableBanner` minimize visibility. *(All 9 original deferred findings remain tracked until formally closed post-commit.)*
  - Residual **parent-directory TOCTOU** limitation (Node.js `fs` without `openat2`/`RESOLVE_BENEATH`).
  - **Missing inline `#external-notice`** when zero context items are selected (questions and history are still sent to the configured provider).
  - **No mandatory per-request consent modal** and **no local-only inference mode**.
  - External provider retention, logging, and training policies are governed by the provider's own terms, not Axiom's local storage.
