# Phase 2 Completion & EEP Pilot Evidence — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Phase:** Phase 2 — Context Intelligence and Privacy Controls  
**Branch:** `docs/phase-0-baseline-review` (uncommitted local state)

---

## 1. Scope Delivered

1. **Typed Context & Provenance (`plugin/src/context/types.ts`):** Defined `ContextSourceType` (`manual`, `workspace_snapshot`, `file_excerpt`, `log_snippet`), `ContextItem`, and `BudgetedContextResult`.
2. **Path Safety & Bounded File Excerpts (`plugin/src/context/path-safety.ts`):** Implemented `resolveSafeWorkspaceFile` and `readSafeFileExcerpt` (`btw_read_file_excerpt` app-only tool) with `realpathSync` containment checks, credential/key file exclusion (`.env*`, `*.pem`, `*.key`, `.git/config`, SSH keys, etc.), binary-file rejection, and line/byte caps.
3. **Secret Redaction & Sanitization (`plugin/src/config/redaction.ts`, `plugin/src/context/snapshot.ts`):** Added `redactSecretsWithReport` (NVIDIA, OpenRouter, Hugging Face, GitHub, Google, AWS, Slack, Bearer tokens, private keys), `stripControlChars` (ANSI CSI/OSC + control characters), and `collectWorkspaceSnapshot` excluding credential filenames from top-level entries.
4. **Deterministic Byte Budgeting (`plugin/src/context/budget.ts`):** Implemented `assembleContextBudget` using `TextEncoder`/`TextDecoder` (browser + Node compatible) with `[Source: ... | Type: ...]` provenance headers, `MAX_CONTEXT_BYTES` (32 KB) enforcement, UTF-8 codepoint-safe truncation, and `[TRUNCATED: context budget reached]` markers.
5. **Pre-Send Context Preview & External Notice (`plugin/src/ui/state.ts`, `plugin/src/app.ts`, `plugin/build.mjs`):** Added toggleable/removable context items, pre-send source/byte/redaction/truncation preview, explicit external transmission notice, and strict exclusion of unselected items from `btw_ask`.

---

## 2. Acceptance Matrix (`AC-P2-01`–`AC-P2-04`)

| ID | Status | Evidence |
| --- | --- | --- |
| AC-P2-01 | **PASS** | `plugin/test/unit/context.test.ts`: verifies typed provenance labels, pre-send `getContextPreview()`, and non-transmission of unselected items. |
| AC-P2-02 | **PASS** | `plugin/test/unit/context.test.ts` & `redaction.test.ts`: verifies redaction of API keys/tokens and ANSI control-character stripping across budget, snapshot, and excerpt paths. |
| AC-P2-03 | **PASS** | `plugin/test/unit/context.test.ts`: verifies `../` traversal, absolute paths, escaping symlinks, `.env*`/`*.key`/`.git/config`, and binary files fail closed. |
| AC-P2-04 | **PASS** | `plugin/test/unit/context.test.ts`: verifies deterministic UTF-8 byte-budget truncation without split multi-byte characters. |

---

## 3. Verification Commands & Results

- `cd plugin && npm run typecheck` -> **PASS** (exit `0`, `tsc --noEmit`, 0 errors).
- `cd plugin && npm test` -> **PASS** (exit `0`, `node --test test/**/*.test.ts`: 35/35 passed, 0 failed, 0 skipped, `393.83ms`).
- `cd plugin && npm run build` -> **PASS** (exit `0`, `Built dist/server.cjs and dist/app.html`).

---

## 4. Risks & Unresolved Host Assumptions

- **Browser/Node Parity Catch:** Initial `Buffer.byteLength` in `budget.ts` would have failed in the browser IIFE bundle (`app.ts`); caught before build by switching to `TextEncoder`/`TextDecoder`.
- **Host Runtime Assumptions (Deferred to Phase 5):** Live Antigravity `app.sendMessage()`, `getHostCapabilities()?.message`, `notifications/cancelled` propagation, `${PLUGIN_DATA}`, `process.cwd()` resolution for `btw_read_file_excerpt` / `btw_workspace_snapshot`, and DOM rendering of `#context-preview` in the host webview remain unverified in a live host until Phase 5.
- **Residual Risk:** Non-standard or custom secret formats without recognizable prefixes pasted manually into `#context-box` will not match `SECRET_PATTERNS`.

---

## 5. EEP Pilot Process Evidence

- **Phase-Gated Execution:** Enforced strict Phase 0 -> P1-A..P1-D -> Phase 1 Integrated Review -> P1R-01..P1R-05 Remediation -> Phase 2 sequence without scope leakage into Phase 3 providers.
- **Cross-Environment Shared Logic:** Extracting pure TypeScript modules (`ui/state.ts`, `context/budget.ts`) enabled deterministic `node:test` coverage of browser-bundled logic using standard Web APIs (`TextEncoder`).
- **Evidence-First Verification:** Every gate required `tsc --noEmit` + `node --test` + `node build.mjs` with zero skipped assertions and zero live network calls.
