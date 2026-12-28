# Phase 5 — P0 + P1 Remediation Report (Axiom / formerly BTW)

**Date:** 2026-12-28  
**Branch:** `docs/phase-0-baseline-review`  
**HEAD:** `ff7f7cb` (uncommitted local working tree; no commits or pushes)  
**Product Working Name:** Axiom (all internal `btw_*`, `btw_btw`, and `ui://btw/app.html` identifiers preserved)

---

## 1. Audit Findings Addressed

1. **P0 (High) — Unchecked manual context transmission bypass:** `app.ts` passed raw `el.contextBox.value.trim()` in `params.context`, and `ui/state.ts` fell back to `params.context` whenever `selectedContext.length === 0`, transmitting unchecked manual context even when the preview showed `Selected: 0/1`.
2. **P1 (Medium) — Credential write silent reset on malformed/insecure `config.json`:** `writeStoredProviderApiKey()` in `credentials.ts` caught parse errors and reset `existingObj = {}` without enforcing `0o600` permissions, risking silent overwrite or loss of other provider keys.
3. **P1 (Low) — Missing `provider` in transport-exception retry state:** `ui/state.ts` catch branch omitted `provider: activeProvider` when saving `lastFailedRequest`.
4. **P1 (Low) — Dead placeholder code:** Removed unused `toToolError_keep_placeholder()` from `server.ts`.
5. **P1 (Low) — Hardcoded `'nvidia'` error attribution:** `registry.ts` reported `'nvidia'` for unknown providers, and `btw_read_file_excerpt` in `server.ts` attributed local path errors to `'nvidia'`.
6. **P1 (Low) — Stale NVIDIA-only app descriptions:** Updated `open_btw` description, `btw_ask` title/description, empty-state copy, and loading fallback text to be provider-neutral.
7. **P1 (Low) — Duplicate fallback model catalog:** Extracted `FALLBACK_CHAT_MODELS` into browser/Node-safe `plugin/src/providers/nvidia-models.ts`, shared by `nvidia.ts` and `app.ts`.

---

## 2. Exact Source Files Changed

- **Added:** `plugin/src/providers/nvidia-models.ts` — pure, Node-free module exporting `FALLBACK_CHAT_MODELS`.
- **Modified:**
  - `plugin/src/ui/state.ts` — gated `params.context` fallback on `state.contextItems.length === 0`; added `provider: activeProvider` to `catch` branch's `lastFailedRequest`.
  - `plugin/src/app.ts` — imported `FALLBACK_CHAT_MODELS` (removed `DEFAULT_CHAT_MODELS`); omitted raw `context` from `controller.sendQuestion()`; updated empty-state and loading fallback strings.
  - `plugin/src/config/credentials.ts` — replaced permissive read block in `writeStoredProviderApiKey()` with `readConfigObject(dataDir, configPath) ?? {}`.
  - `plugin/src/providers/nvidia.ts` — imported and re-exported `FALLBACK_CHAT_MODELS` from `./nvidia-models.ts`.
  - `plugin/src/providers/registry.ts` — passed `id` instead of `'nvidia'` to `makeNormalizedError()`.
  - `plugin/src/server.ts` — removed `toToolError_keep_placeholder()`; added `toLocalToolError()` (redacted, no hardcoded provider) for `btw_read_file_excerpt`; updated `open_btw` description and `btw_ask` title/description.

---

## 3. Exact Tests Added or Changed

- `plugin/test/ui/state.test.ts`:
  - Added `P0 regression: unchecked manual context is never transmitted via params.context fallback`.
  - Added `P0 regression: retry after failure does not transmit unchecked manual context`.
  - Added `P1 regression: transport exception records activeProvider and retry reuses it`.
- `plugin/test/unit/credentials.test.ts`:
  - Added `P1 regression: writeStoredProviderApiKey fails closed on malformed or insecure config and preserves other provider keys`.
  - Updated `AC-P1C-01` pre-existing file setup from `0o644` to `0o600` to align with the explicit fail-closed P1 requirement (old `0o644` write-repair behavior is intentionally superseded by fail-closed rejection, verified by the new regression test).
- `plugin/test/providers/providers.test.ts`:
  - Strengthened `AC-P3-01` to assert `e.normalized.provider === 'unknown'`.
  - Strengthened `AC-P3-04` to assert `e.normalized.provider === 'huggingface'`.
- `plugin/test/unit/context.test.ts`:
  - Strengthened `AC-P2-03` to assert `btw_read_file_excerpt` returns `normalizedError.provider === undefined`.
- `plugin/test/integration/mcp-server.test.ts`:
  - Strengthened tool-registration test to assert `open_btw` and `btw_ask` titles/descriptions are provider-neutral while preserving `aux_pane` and internal tool names.

---

## 4. RED Evidence (Before Source Fixes)

Command: `cd plugin && node --test test/ui/state.test.ts test/unit/credentials.test.ts test/providers/providers.test.ts test/unit/context.test.ts test/integration/mcp-server.test.ts` (exit `1`, 32 tests: 25 pass, **7 fail**):

1. `P0 regression: unchecked manual context is never transmitted via params.context fallback` — `AssertionError: actual 'Manual secret value' !== expected undefined` (`state.test.ts:339`).
2. `P0 regression: retry after failure does not transmit unchecked manual context` — `AssertionError: actual 'Do not send me' !== expected undefined` (`state.test.ts:398`).
3. `P1 regression: transport exception records activeProvider and retry reuses it` — `AssertionError: actual undefined !== expected 'openrouter'` (`state.test.ts:423`).
4. `P1 regression: writeStoredProviderApiKey fails closed on malformed or insecure config and preserves other provider keys` — `AssertionError: Missing expected exception` (`credentials.test.ts:226`).
5. `AC-P3-01: ProviderRegistry exposes nvidia, openrouter, and huggingface equally and rejects unknown` — `AssertionError: validation function returned false` (`providers.test.ts:25`, error attributed to `'nvidia'` instead of `'unknown'`).
6. `AC-P2-03: path safety rejects traversal, escaping symlinks, credential files, and binary files` — `AssertionError: actual 'nvidia' !== expected undefined` (`context.test.ts:155`).
7. `MCP server exposes isolated app-only tools and ui://btw/app.html resource` — `AssertionError: !openBtw.description.includes('NVIDIA NIM free models')` (`mcp-server.test.ts:50`).

---

## 5. GREEN Evidence (After Source Fixes)

All 7 previously failing tests passed alongside all existing tests with zero failures and zero skips.

---

## 6–8. Full Test Suite, Typecheck & Build Results

- `cd plugin && npm run typecheck` (`tsc --noEmit`) — exit `0`, 0 errors.
- `cd plugin && npm test` (`node --test test/**/*.test.ts`) — exit `0`, **49 tests, 49 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo**, duration `1901.03ms`.
- `cd plugin && npm run build` (`node build.mjs`) — exit `0`, `Built dist/server.cjs and dist/app.html`.
- `git diff --check` — exit `0` (no whitespace/conflict issues).

---

## 9. Build Reproducibility (SHA-256)

| Artifact | Pre-remediation baseline | Build 1 (post-fix) | Build 2 (repeat) | Size (bytes) | Reproducible? |
| --- | --- | --- | --- | --- | --- |
| `plugin/dist/server.cjs` | `71a69fad71d124df54a0e34fac65e8baccdeed5e79f5bbe0c9a287a1ee13d7ff` | `9e6a843e81613cc1eb829c43f2bd3516c0f16bcc14c4f4cea9a6a67e92a3513b` | `9e6a843e81613cc1eb829c43f2bd3516c0f16bcc14c4f4cea9a6a67e92a3513b` | `1420685` | **Yes (exact match)** |
| `plugin/dist/app.html` | `87c4d90d456d624a15fa0a3256cdec5b047dd8d235b46920458b2e181025f2d9` | `21a6e934e58c1993c29491633922cf0e6b50fff9654c526cc9e4adfda2ac0fe1` | `21a6e934e58c1993c29491633922cf0e6b50fff9654c526cc9e4adfda2ac0fe1` | `697756` | **Yes (exact match)** |

Bundle spot check verified `toToolError_keep_placeholder` is absent and provider-neutral strings (`configured inference providers`, `Ask BTW Side-Chat`, `via the selected inference provider`, `Pick a provider and model below`) are present.

---

## 10–13. Security & Metadata Impact

- **Context-selection privacy (P0):** `state.contextItems` is now authoritative in the UI and controller whenever any context item exists. Unchecking the manual context checkbox strictly prevents transmission through `params.context` on both initial send and retry. Legacy direct `params.context` remains supported only when `state.contextItems` is empty.
- **Credential fail-closed write (P1):** `writeStoredProviderApiKey()` rejects malformed JSON, non-object JSON, non-regular files, symlinks, and insecure (`mode & 0o077 !== 0`) permissions without overwriting, mutating permissions, or leaking contents. Valid `0o600` multi-provider configs preserve unrelated keys across updates.
- **Retry provider fidelity (P1):** Transport exceptions record `provider: activeProvider`, ensuring retries never silently switch to a newly selected provider.
- **Provider metadata & dead code (P1):** Removed `toToolError_keep_placeholder()`; unknown-provider errors report the offending ID; local `btw_read_file_excerpt` errors omit fake provider attribution; app-level copy is provider-neutral; `FALLBACK_CHAT_MODELS` has a single browser/Node-safe source.

---

## 14. Verification Tiers & Remaining Limitations

- **Automated verification (executed this task):** 49/49 `node:test` cases, `tsc --noEmit`, `node build.mjs` (x2), `git diff --check`.
- **Mock-host browser verification (executed this task):** Playwright headless Chrome test (`browser-layout.test.ts`) against rebuilt `dist/app.html` in a simulated split-screen `<iframe>`. Not a live Antigravity host.
- **Previously reported manual observations (not re-verified here):** `aux_pane` opening, primary chat usability, NVIDIA NIM live inference, copy-response button, model catalog visibility (`PHASE_5_EVALUATION_REPORT.md` §8).
- **New manual verification performed in this task:** None (no access to live Antigravity UI).
- **External provider checks not performed:** No paid or keyed API calls run. OpenRouter live inference remains **PENDING**; Hugging Face live inference remains **EXTERNALLY BLOCKED** by account/credit requirements.
- **Remaining limitations:** Pattern-based secret redaction remains best-effort (misses case variants and arbitrary custom formats). Favorites/recents remain in-memory per session. Existing `config.json` with `0o644` permissions must now be chmod'd to `0o600` (or removed) by the user before saving new keys. `diff_output.txt` remains untracked at repo root from Phase 0.

---

## 15. Outstanding Manual Antigravity Host QA Checklist

1. Reload/restart `btw_btw` in Antigravity MCP Servers settings and open BTW in `aux_pane`.
2. Manual context **selected**: confirm it appears in preview and reaches the model response.
3. Manual context **unchecked**: confirm preview shows `Selected: 0/1`, hides `#context-redacted-preview`/`#external-notice`, and does not transmit the pasted text.
4. Redacted preview & external-transmission disclosure: paste a synthetic `nvapi-FakeTestKey12345` marker, confirm `[REDACTED_NVIDIA_KEY]` in preview and disclaimer text.
5. Workspace snapshot selection: attach snapshot, verify provenance label, toggle on/off.
6. Cancel and retry lifecycle: cancel an in-flight request (`Cancel` button / `Escape`); trigger a recoverable error and retry.
7. Retry provider preservation: fail a request on provider A, switch selector to provider B, click `Retry`, confirm provider A is reused.
8. Copy-code button on a fenced `<pre>` block.
9. Keyboard shortcuts: `Enter` sends, `Shift+Enter` inserts newline, `Escape` cancels or closes open panels.
10. Live inference: confirm NVIDIA NIM; run one OpenRouter smoke check (when ready); record Hugging Face disposition (externally blocked until account/credits available).

---

## 16. Final Git State & Boundary Confirmation

- Branch: `docs/phase-0-baseline-review`, HEAD: `ff7f7cb`, Upstream: `origin/docs/phase-0-baseline-review`.
- No commits, pushes, pulls, fetches, merges, branch changes, dependency changes, deployments, GitHub changes, Notion edits, EEP edits, Phase 6 work, or Axiom branding migration occurred. All internal BTW identifiers remain preserved.

---

## 17. F-01 Follow-Up Addendum — End-to-End Outbound Exclusion Evidence (2026-12-28)

- **Original Audit Finding (F-01):** Controller tests in `plugin/test/ui/state.test.ts` intercepted `host.callServerTool` arguments rather than verifying the serialized HTTP request body sent to the provider transport.
- **Root-Cause Classification:** Test-coverage gap only. No production transmission defect existed. No production code was changed.
- **Test Added:** `F-01 regression: createBtwUiController -> btw_ask -> fetchImpl excludes unchecked manual context and includes selected context in serialized HTTP body` in `plugin/test/unit/context.test.ts`.
- **Execution Path:** `createBtwUiController` → `sendQuestion()` → `callServerTool('btw_ask')` → `InMemoryTransport` → real `btw_ask` handler → `buildChatMessages()` → NVIDIA adapter → injected `spyFetch` (`init.body`).
- **Baseline / RED-GREEN Outcome:** Passed immediately against existing remediation code (`8.31ms`). No artificial production edit was made.
- **Assertions Verified:**
  - Unchecked manual marker `F01_UNCHECKED_MANUAL_SECRET_7f92` absent from serialized `init.body` (Scenario A & Scenario C), including when legacy `params.context` was supplied.
  - Selected manual marker `F01_SELECTED_MANUAL_CONTEXT_31ac` present inside `<untrusted_context>` in the last `user` message of serialized `init.body` (Scenario B).
  - Selected workspace snapshot marker `F01_SELECTED_WORKSPACE_CONTEXT_9c4e` present while unchecked manual marker remained absent (Scenario C).
- **Verification Results:**
  - `node --test test/unit/context.test.ts`: exit `0` (6/6 passed).
  - `node --test test/unit/context.test.ts test/integration/mcp-server.test.ts`: exit `0` (11/11 passed).
  - `npm test`: exit `0` (**50/50** passed, 0 failed, 0 cancelled, 0 skipped, 0 todo, `1867.46ms`).
  - `npm run typecheck`: exit `0` (0 errors).
  - `npm run build`: exit `0` (identical SHA-256 hashes: `dist/server.cjs` `9e6a843e81613cc1eb829c43f2bd3516c0f16bcc14c4f4cea9a6a67e92a3513b`, `dist/app.html` `21a6e934e58c1993c29491633922cf0e6b50fff9654c526cc9e4adfda2ac0fe1`).
  - `git diff --check`: exit `0`.
- **Remaining Findings (Unchanged):** F-02 (direct-controller `lastFailedRequest.context` edge case), live Antigravity `aux_pane` QA checklist, OpenRouter live inference (**PENDING**), and Hugging Face live inference (**EXTERNALLY BLOCKED**).
- **Limitations:** Uses `InMemoryTransport` and injected `spyFetch` (no real network or native Antigravity iframe); tests the NVIDIA adapter path for outbound serialization.

---

## 18. F-02 Remediation — Direct-Controller `lastFailedRequest.context` Fix (2026-12-28)

- **Classification:** Confirmed production security-boundary defect (P0).
- **Root Cause:** `plugin/src/ui/state.ts` retained raw `context: params.context` on `state.lastFailedRequest` in both the retryable `result.isError` branch and the transport-exception `catch` branch. If a direct controller caller suppressed `params.context` via an unchecked `manual` item, hit a retryable failure, removed `contextItems`, and called `retryLastRequest()`, the stale `params.context` leaked into the serialized HTTP `fetch()` body. Additionally, `item.selected !== false` treated `selected: undefined` as selected.
- **RED Evidence (before fix):** `F-02 regression: lastFailedRequest and retry never reintroduce unchecked, removed, historical, or ambiguous context into serialized HTTP body` failed at `context.test.ts:383` (`bodyA.includes('F02_UNCHECKED_CONTEXT_SECRET_a19d')` was `true`, expected `false`; exit `1`).
- **Production Change (`plugin/src/ui/state.ts`):**
  - Removed `context?: string` from `UiState['lastFailedRequest']` and stopped storing `context` in both error branches.
  - Updated `retryLastRequest()` to pass only `{ question, model, provider }`.
  - Tightened `sendQuestion()` and `getContextPreview()` to require explicit `item.selected === true`.
- **Regression Test (`plugin/test/unit/context.test.ts`):**
  - Test name: `F-02 regression: lastFailedRequest and retry never reintroduce unchecked, removed, historical, or ambiguous context into serialized HTTP body`.
  - Covers: HTTP 500 retry after removing unchecked manual item, transport-exception retry after removing unchecked manual item, no implicit restoration of historical legacy `params.context`, deselection of previously selected manual context before retry while retaining selected workspace snapshot inside `<untrusted_context>`, repeated failure/retry isolation, fail-closed preview + HTTP exclusion for `selected: undefined`, and cross-controller isolation.
- **Verification Results:**
  - `node --test test/unit/context.test.ts`: exit `0` (7/7 passed, `268.88ms`).
  - `node --test test/unit/context.test.ts test/integration/mcp-server.test.ts`: exit `0` (12/12 passed, `304.18ms`).
  - `npm test`: exit `0` (**51/51** passed, 0 failed, 0 cancelled, 0 skipped, 0 todo, `1877.35ms`).
  - `npm run typecheck`: exit `0` (0 errors).
  - `npm run build` (x2): exit `0`, reproducible SHA-256 hashes:
    - `plugin/dist/server.cjs`: `9e6a843e81613cc1eb829c43f2bd3516c0f16bcc14c4f4cea9a6a67e92a3513b` (`1420685` bytes).
    - `plugin/dist/app.html`: `9b51211eafbed49b9c5550cd4d2a34512b60732c91e7cef23c55141803057362` (`697821` bytes).
  - `git diff --check`: exit `0`.
- **Remaining Open:** Live Antigravity `aux_pane` QA, OpenRouter live inference (**PENDING**), Hugging Face live inference (**EXTERNALLY BLOCKED**).

---

## 19. Stitch UI Refinement Implementation (2026-12-28)

- **Scope:** Implemented all eight approved Google Stitch screens (`Main Workspace`, `Context Expanded`, `Context Browser`, `Model Selector`, `Settings`, `Composer States`, `Empty Conversation`, `Loading & Error States`) inside the existing Axiom plugin without altering `server.ts`, MCP identifiers, provider integrations, F-01 outbound exclusion, or F-02 retry/strict-selection guarantees.
- **Security Preserved:**
  - `F-01` and `F-02` regression tests in `plugin/test/unit/context.test.ts` remain unmodified and **PASS**.
  - Strict selection (`item.selected === true`) and `lastFailedRequest` (no `context` field) remain intact.
  - API key fields remain masked (`type="password"`) by default and auto-reset to masked on close, save, or provider switch.
  - `Copy error log` applies `redactSecrets()` before clipboard write.
  - Zero external CDNs, remote fonts, remote icon libraries, or third-party animation libraries added.
- **Build & Test Evidence:**
  - `npm run typecheck`: exit `0`, 0 errors.
  - `npm run build` (x2): reproducible `dist/server.cjs` (`9e6a843e81613cc1eb829c43f2bd3516c0f16bcc14c4f4cea9a6a67e92a3513b`) and `dist/app.html` (`7d1473bf6b98eafebdaae1193bfa50af14fff8c9ae615c333023f8d49771e153`).
  - `npm test`: **52/52 PASS**, 0 failed, 0 skipped.
  - `git diff --check`: exit `0`.

---

## 20. Axiom Display-Name Rename (2026-12-28)

- **Scope:** Renamed all live `BTW Side-Chat` / `btw-side-chat` / `Cancel BTW Request` display strings to `Axiom`, added `plugin/assets/logo.svg`, added `displayName: "Axiom"` and `logo: "assets/logo.svg"` to `plugin/plugin.json`, updated promoted message provenance to `[From Axiom]\n`, and updated `README.md` (`**Axiom**`, `open Settings`).
- **Preserved:** Internal plugin slug `"btw"`, credential path `plugin_data/btw/config.json`, `ui://btw/app.html`, `open_btw`, `btw_*`, `F-01`, and `F-02`. Dated historical entries above remain verbatim for audit integrity.

---

## 21. Pre-Publication Reconciliation Note (`PRR-001`, 2026-12-29)

- `diff_output.txt` referenced in §14 (historical snapshot) is no longer present in the working tree.
- See `docs/engineering/PHASE_5_EVALUATION_REPORT.md` §14 for consolidated `PRR-001` reconciliation (privacy scrub, stable `server.ts` function references, C4 observable regression test, Notion-maintained `PRJ-01`–`PRJ-12` / `ADR-01`–`ADR-12` / `AXIOM-PRJ-ARCH-002` scope note, and Phase 1 Project Intelligence remaining **NOT IMPLEMENTED**).




