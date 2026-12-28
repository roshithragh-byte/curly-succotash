# Phase 1 Integrated Engineering Review — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Reviewer:** Principal Engineer / QA Lead (Antigravity)  
**Branch:** `docs/phase-0-baseline-review` (uncommitted Phase 1 working tree)  
**Scope:** Complete Phase 1 implementation (`P1-A` through `P1-D`) across `plugin/`

---

## 1. Executive Summary & Recommendation

**Recommendation: Phase 1 is READY for Phase 2** (with 1 Medium UI-feedback finding and 4 Low findings documented below; 0 Critical and 0 High findings).

All four Phase 1 workstreams (`P1-A` test/typecheck foundation, `P1-B` reliability/cancellation/bounds, `P1-C` credential/rendering security, `P1-D` UI state correctness) are cleanly integrated, preserve existing MCP tool/resource contracts, and pass strict `tsc --noEmit`, 28/28 deterministic `node:test` cases, and `node build.mjs`.

---

## 2. Findings Summary

| ID | Severity | Category | Finding | Location |
| --- | --- | --- | --- | --- |
| P1R-01 | **Medium** | UI Error Feedback | When `btw_set_key` returns `isError: true` (e.g., `< 8` chars or whitespace/newline rejected by `validateApiKeyFormat`), `app.ts` keeps `#key-panel` open and avoids setting `hasApiKey = true`, but does not render the validation error message to the user. | `plugin/src/app.ts` (`el.keySave.onclick`) |
| P1R-02 | **Low** | Maintainability / Limits | `MAX_HISTORY_TURNS = 20` is defined independently in both `server.ts` and `ui/state.ts`. Values currently match, but a future edit to one could drift from the other. | `plugin/src/server.ts:20`, `plugin/src/ui/state.ts:1` |
| P1R-03 | **Low** | Diagnostics | `open_btw` catches `CredentialConfigError` and sets `hasApiKey = false` without surfacing `invalid_configuration` until the user invokes `btw_ask`. Fail-closed behavior is preserved, but early diagnostic visibility is delayed. | `plugin/src/server.ts` (`open_btw` handler) |
| P1R-04 | **Low** | Input Recovery | `app.ts` clears `el.promptInput.value` before `controller.sendQuestion()` completes. Recoverable errors keep `lastFailedRequest` for the **Retry** button, but non-retryable `invalid_request` errors (e.g., oversized prompt) leave the input box empty. | `plugin/src/app.ts` (`sendQuestion`) |
| P1R-05 | **Low** | Defense-in-Depth | `writeStoredNvidiaApiKey` enforces `0o600` atomically on write, while `readStoredNvidiaApiKey` rejects symlinks/non-regular files/malformed JSON but does not reject a pre-existing regular file with `0o644` permissions on read. | `plugin/src/config/credentials.ts` |

*(Historical note from 2026-12-05: untracked `diff_output.txt` was present at repository root from earlier Phase 0 diff inspection; outside `plugin/` and not part of Phase 1. No longer present as of 2026-12-29.)*

---

## 3. Cross-Workstream Integration Review

1. **Request Lifecycle, Cancellation, Timeout & UI State (`P1-B` + `P1-D`):**
   - `app.ts` delegates to `createBtwUiController` (`ui/state.ts`), which generates a unique `requestId`, passes it to `btw_ask`, and tracks `activeRequestId`.
   - `server.ts` tracks `activeRequests` by `requestId`, combines `manualController.signal`, `timeoutController.signal`, and SDK `extra.signal` via `AbortSignal.any`, and cleans up `activeRequests` in `finally` only if the map still holds the current controller.
   - `btw_cancel` aborts the active controller and returns `{ cancelled, requestId, status }`. On `cancelled: true`, `ui/state.ts` transitions immediately and ignores any late `btw_ask` settlement via the `activeRequestId` stale-response guard.
2. **Credential Persistence, Provider Requests & Redaction (`P1-B` + `P1-C`):**
   - `credentials.ts` enforces `lstatSync` symlink rejection on both `dataDir` and `config.json`, exclusive temp-file creation (`O_CREAT | O_EXCL | O_WRONLY | O_NOFOLLOW`, `0o600`), `fsyncSync`, `renameSync`, and `chmodSync(0o600)`.
   - `redactSecrets()` is applied at `makeNormalizedError()`, `buildChatMessages()`, and `btw_workspace_snapshot`, ensuring upstream error bodies cannot echo `nvapi-*`, `sk-or-*`, `hf_*`, `Bearer *`, or private keys.
3. **Context Construction, Trust Boundaries & Markdown (`P1-B` + `P1-C`):**
   - `buildChatMessages()` enforces `messages[0]` as fixed `SYSTEM_INSTRUCTION`, bounds history via `boundHistory()`, and isolates context inside `<untrusted_context>` in the `user`-role message.
   - `renderSafeMarkdown()` in `ui/markdown.ts` escapes `&<>"'` before formatting, blocks `javascript:`/`data:`/`vbscript:` links and `<img>` tags, and preserves `http:`/`https:` links with `rel="noopener noreferrer"`.
4. **Promotion & Sidecar Isolation (`P1-A` + `P1-D`):**
   - `btw_list_models`, `btw_ask`, `btw_cancel`, `btw_set_key`, and `btw_workspace_snapshot` all declare `_meta.ui.visibility: ['app']`.
   - `promoteTurn()` in `ui/state.ts` transitions `idle -> sending -> sent | failed` only after `await host.sendMessage()` settles, prevents duplicate clicks, preserves `turn.text` on failure, and retains `[From /btw side-chat]\n`.

---

## 4. Regression & Compatibility Check

- **MCP Contracts:** Resource `ui://btw/app.html` (`text/html;profile=mcp-app`), `open_btw` (`com.google.antigravity/ui` `aux_pane` and `global` entrypoints), and existing tool names/schemas are preserved. `btw_ask.requestId` is optional, maintaining backward compatibility.
- **Error Contract Compatibility:** `toToolError()` preserves `isError: true`, `structuredContent.error` (string code), and `structuredContent.message`, while adding `structuredContent.normalizedError`.
- **Build Consistency:** `node build.mjs` cleanly bundles `dist/server.cjs` and single-file `dist/app.html` with `tsc --noEmit` passing (`strict: true`, `noEmit: true`).

---

## 5. Security Review & Test Quality

- **Verified Security Properties:** Symlink rejection (`dataDir` and `config.json`), exclusive `O_EXCL` temp-file creation + `0o600` enforcement on existing `0o644` files, fail-closed `invalid_configuration` on malformed JSON, secret redaction in errors/context/snapshots, XSS/unsafe-URL blocking in `renderSafeMarkdown()`, and structural prompt isolation in `buildChatMessages()` are all exercised against real filesystem/code modules (not mocked helpers).
- **Test Gaps / Mock Boundaries:**
  - Upstream NVIDIA NIM HTTP calls are mocked via `fetchImpl` (deterministic by design; live smoke tests deferred).
  - `app.ts` DOM event wiring (`el.keySave.onclick`, `el.snapshotBtn.onclick`, `renderMessages()` DOM nodes) is not executed in a browser/DOM harness; `ui/state.ts` controller logic is tested directly in Node.
  - Antigravity host behavior (`app.sendMessage()`, `getHostCapabilities()?.message`, `notifications/cancelled` propagation from `app.callServerTool()`, `${PLUGIN_DATA}`, `process.cwd()`) remains **unverified** until Phase 5 live runtime QA.

---

## 6. Repository Integrity & Verification Evidence

- **Branch & Scope:** `docs/phase-0-baseline-review`. Modified/added files under `plugin/` are strictly confined to Phase 1 (`P1-A`–`P1-D`); `SKILL.md`, `scripts/snapshot_context.py`, `references/`, and `main` are untouched. No commits, pushes, resets, or Phase 2 changes were made.
- **Exact Verification Commands (Post-Remediation):**
  - `cd plugin && npm run typecheck` -> **PASS** (exit `0`, `tsc --noEmit`, 0 errors).
  - `cd plugin && npm test` -> **PASS** (exit `0`, `node --test test/**/*.test.ts`: 31/31 passed, 0 failed, 0 skipped, `373.16ms`).
  - `cd plugin && npm run build` -> **PASS** (exit `0`, `Built dist/server.cjs and dist/app.html`).

---

## 7. Remediation Pass Disposition (`P1R-01`–`P1R-05`)

| ID | Disposition | Implementation & Test Evidence |
| --- | --- | --- |
| P1R-01 | **RESOLVED** | Added `saveApiKey()` + `keyError` state in `plugin/src/ui/state.ts`, `#key-error` banner in `plugin/build.mjs`, and `updateKeyUi()` wiring in `plugin/src/app.ts`. Verified by `P1R-01` test in `plugin/test/ui/state.test.ts`. |
| P1R-02 | **RESOLVED** | Extracted authoritative limits (`MAX_HISTORY_TURNS = 20`, etc.) into `plugin/src/config/limits.ts` and imported across `plugin/src/server.ts` and `plugin/src/ui/state.ts`. Verified by `P1R-02` test in `plugin/test/ui/state.test.ts`. |
| P1R-03 | **RESOLVED** | `open_btw` in `plugin/src/server.ts` catches `CredentialConfigError` and returns redacted `configError` in `structuredContent` without exposing secrets or paths; `app.ts` displays it immediately in `#key-panel`. Verified by `P1R-03` test in `plugin/test/unit/credentials.test.ts`. |
| P1R-04 | **RESOLVED** | `sendQuestion()` in `plugin/src/ui/state.ts` returns `restorePrompt` on failed submissions (including non-retryable `invalid_request`), and `app.ts` restores `#prompt-input` if empty. Verified by `P1R-04` test in `plugin/test/ui/state.test.ts`. |
| P1R-05 | **RESOLVED** | `readStoredNvidiaApiKey()` in `plugin/src/config/credentials.ts` rejects `(fileStat.mode & 0o077) !== 0` with `CredentialConfigError('invalid_configuration', ...)` without mutating file permissions. Verified by `P1R-05` test in `plugin/test/unit/credentials.test.ts`. |
