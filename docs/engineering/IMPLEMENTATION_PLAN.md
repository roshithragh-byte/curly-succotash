# Implementation Plan — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Current Phase:** Phase 0 (complete upon user acceptance)  
**Next Authorized Step:** Phase 1 (requires explicit user approval)

---

## Sequential Phase Roadmap

### Phase 1 — Reliability, Security, and Test Foundation (REV-05)
- **Dependencies:** Phase 0 acceptance.
- **Sub-phases:**
  - **P1-A — Test & Typecheck Foundation:**
    1. Add `tsconfig.json` (`strict: true`, `noEmit: true`) and `typecheck` script.
    2. Replace the failing `npm test` placeholder with a deterministic `node --test` suite.
    3. Write baseline unit/integration tests for `open_btw`, `btw_list_models`, `btw_ask`, `btw_set_key`, and `btw_workspace_snapshot` using mocked `fetch()`, verifying `visibility: ['app']` isolation.
  - **P1-B — Request Reliability:**
    1. Add bounded `AbortController` timeouts to `btw_ask` and `btw_list_models`.
    2. Implement end-to-end cancellation across UI, server `requestId` registry (`extra.signal` + explicit `btw_cancel` fallback), and provider `fetch(signal)`.
    3. Bound `history` turn count and payload byte size on both UI and server.
    4. Normalize provider/network errors without leaking secrets or raw auth headers.
  - **P1-C — Credential & Rendering Security:**
    1. Harden `config.json` persistence: reject symlinks (`lstatSync` / `O_NOFOLLOW`), write atomically via temp file + `renameSync`, enforce `0o600` on existing files (`chmodSync` + `statSync`), and fail closed on malformed JSON.
    2. Validate API key format/non-empty input and redact secret patterns in logs and normalized errors.
    3. Replace `formatText()` regexes with a safe, strict Markdown renderer (no raw HTML, `http:`/`https:` link allowlist, `rel="noopener noreferrer"`).
  - **P1-D — UI State Correctness:**
    1. Fix `Send to main chat` promotion button to show `Sending...` while pending, `Sent` only after `await app.sendMessage()` resolves, and restore/surface errors on rejection.
    2. Add clean loading, timeout, error, and cancel state transitions so `isSending` and composer controls never get stuck.
- **Impacted Areas:** `plugin/package.json`, `plugin/tsconfig.json`, `plugin/src/server.ts`, `plugin/src/app.ts`, new `plugin/src/ui/markdown.ts`, `plugin/src/config/`, `plugin/test/`.
- **Risks & Rollback:** Changing `app.ts` rendering or `server.ts` validation could break host iframe compatibility; mitigate via `node build.mjs` + contract tests. Rollback is a clean revert of `plugin/src/` and `plugin/dist/` commits.
- **Estimated Effort (by sub-phase):**
  - `P1-A` (Test & Typecheck Foundation): 0.5–1 session.
  - `P1-B` (Request Reliability & Cancellation): 0.5–1 session.
  - `P1-C` (Credential & Rendering Security): 0.5–1 session.
  - `P1-D` (UI State Correctness): 0.25–0.5 session.

### Phase 2 — Context Intelligence and Privacy Controls
- **Dependencies:** Phase 1 gate passed and approved.
- **Tasks:**
  1. Define typed `ContextSource` contracts (`manual`, `workspace_snapshot`, `file_excerpt`, `log_snippet`) with provenance labels.
  2. Add pre-transmission context preview UI and explicit external-provider transmission notice.
  3. Implement secret redaction and credential-file exclusion (`.env*`, `*.key`, `*.pem`, `.git/config`) for snapshots and optional bounded file excerpts.
  4. Implement workspace-root path canonicalization (`realpath`) and deterministic byte/token truncation budgets.
- **Impacted Areas:** `plugin/src/context/`, `plugin/src/server.ts`, `plugin/src/app.ts`, `scripts/snapshot_context.py`.
- **Risks & Rollback:** Over-aggressive redaction could mask legitimate code snippets; make redaction rules explicit and unit-tested.

### Phase 3 — Provider Architecture and Integrations
- **Dependencies:** Phase 2 gate passed and approved.
- **Tasks:**
  1. Extract `ProviderAdapter` interface, `ProviderRegistry`, and SSRF/URL allowlist policy.
  2. Refactor NVIDIA NIM into `providers/nvidia.ts` with regression tests.
  3. Implement OpenRouter adapter (`providers/openrouter.ts`) with exact model IDs, `/models` capability metadata, and usage parsing.
  4. Implement Hugging Face adapter (`providers/huggingface.ts`) with task-aware chat-completions support and explicit unsupported-task errors.
  5. Update UI provider selector and per-provider key management (`NVIDIA`, `OpenRouter`, `Hugging Face`) with no silent failover.
- **Impacted Areas:** `plugin/src/providers/`, `plugin/src/config/`, `plugin/src/server.ts`, `plugin/src/app.ts`.
- **Risks & Rollback:** Hugging Face model/router API variance; mitigate by explicit capability checks and mocked contract tests.

### Phase 4 — Small, High-Value UX Improvements
- **Dependencies:** Phase 3 gate passed and approved.
- **Tasks:**
  1. Add prompt presets (`Quick`, `Explain`, `Debug`, `Review`, `Compare`, `Research`, `Workspace`) with `Quick` as default.
  2. Add recent/favorite models, verified capability badges, copy answer/code, retry last request, cancel generation, and adjustable answer length.
  3. Add streaming responses and usage/latency indicators only where host and provider support them reliably.
- **Impacted Areas:** `plugin/src/ui/`, `plugin/src/app.ts`, `plugin/build.mjs` CSS.

### Phase 5 — Independent Evaluation and Antigravity Runtime QA
- **Dependencies:** Phases 1–4 accepted.
- **Tasks:**
  1. Build and run packaged plugin in Google Antigravity (`aux_pane` and `global` entrypoints).
  2. Verify isolation, promotion, context preview, provider selection, cancellation, error/outage handling, and mode evaluation set.
  3. Produce sanitized runtime QA evidence.

### Phase 6 — Release Readiness and Handoff
- **Dependencies:** Phase 5 accepted + explicit human release authorization.
- **Tasks:**
  1. Run full test, typecheck, security, and build checks.
  2. Audit `README.md`, `SKILL.md`, `plugin/dist/`, licenses, and `git status`.
  3. Present release checklist and exact proposed commit/tag/push actions for user approval.
