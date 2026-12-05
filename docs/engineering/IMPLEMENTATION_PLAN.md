# Implementation Plan — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Current Phase:** Phase 0 (complete upon user acceptance)  
**Next Authorized Step:** Phase 1 (requires explicit user approval)

---

## Sequential Phase Roadmap

### Phase 1 — Reliability, Security, and Test Foundation
- **Dependencies:** Phase 0 acceptance.
- **Tasks:**
  1. Add `tsconfig.json`, `typecheck` script, and Node test runner (`node --test` or equivalent lightweight harness) replacing the failing `npm test` placeholder.
  2. Write baseline unit/integration tests for `btw_list_models`, `btw_ask`, `btw_set_key`, `btw_workspace_snapshot`, and `open_btw` using mocked `fetch()`.
  3. Add bounded `AbortController` timeouts and cancellation support to `btw_ask`.
  4. Bound `history` turn count and payload byte size on both UI and server.
  5. Harden credential persistence (`chmodSync(0o600)`, non-empty/format validation, secret redaction in errors/logs).
  6. Replace `formatText()` regexes with a safe, strict Markdown renderer (no raw HTML, safe links).
  7. Fix `Send to main chat` promotion button to confirm `await app.sendMessage()` before showing `Sent`.
- **Impacted Areas:** `plugin/package.json`, `plugin/src/server.ts`, `plugin/src/app.ts`, new `plugin/src/ui/markdown.ts`, `plugin/src/config/`, `plugin/test/`.
- **Risks & Rollback:** Changing `app.ts` rendering or `server.ts` validation could break host iframe compatibility; mitigate via `node build.mjs` + contract tests. Rollback is a clean revert of `plugin/src/` and `plugin/dist/` commits.
- **Estimated Effort:** 1–2 focused sessions.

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
