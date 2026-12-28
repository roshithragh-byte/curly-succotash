# Phase 5 Independent Evaluation & Antigravity Runtime QA Report

**Date:** 2026-12-06  
**Phase:** Phase 5 — Independent Evaluation and Antigravity Runtime QA  
**Branch:** `docs/phase-0-baseline-review` (uncommitted Phase 1–5 working tree)

---

## 1. Evidence Classification

This report strictly separates four levels of verification evidence:
1. **Automated Unit & Integration Tests (`node:test`):** Deterministic tests over `InMemoryTransport`, real temp-dir filesystem checks, and pure UI state controller (`42/42` passing).
2. **Mocked Provider Tests:** Deterministic `fetchImpl` mocks for NVIDIA NIM, OpenRouter, and Hugging Face (`providers.test.ts`, `reliability.test.ts`).
3. **Compiled Bundle Stdio Verification:** Real child-process execution of `node plugin/dist/server.cjs --data_dir=<tmpDir>` over `StdioClientTransport`.
4. **Live Antigravity Host UI & Live Provider Inference:** Interactive side-pane rendering, `app.sendMessage()`, clipboard, and keyed external API calls.

---

## 2. Verification Commands & Results

| Check | Command | Exit | Status |
| --- | --- | --- | --- |
| Strict Typecheck | `cd plugin && npm run typecheck` | `0` | **PASS** (0 errors) |
| Complete Test Suite | `cd plugin && npm test` | `0` | **PASS** (42/42 passed, 0 failed, 0 skipped, `442.51ms`) |
| Production Build | `cd plugin && npm run build` | `0` | **PASS** (`Built dist/server.cjs and dist/app.html`) |
| Compiled Stdio Bundle QA | `node -e "...StdioClientTransport(dist/server.cjs)..."` | `0` | **PASS** (`STDIO_BUNDLE_QA: PASS`; 7 tools registered, `ui://btw/app.html` verified, snapshot/excerpt/path-block/provider-fail-closed/cancel-noop verified) |

---

## 3. Evaluation Scenario Matrix (`AC-P5-01`, `AC-P5-02`, and Phase 5 Scenarios)

| Scenario | Evidence Tier | Status | Notes |
| --- | --- | --- | --- |
| Plugin symlink & model-visible tool isolation (`~/.gemini/config/plugins/btw`, `open_btw.json`) | Host MCP Config Inspection | **PASS** | Only `open_btw` is exposed to the main Antigravity model; 6 app-only tools (`visibility: ['app']`) are hidden. |
| Compiled `dist/server.cjs` stdio startup, `ui://btw/app.html` resource, and Phase 1–4 DOM IDs | Compiled Stdio Bundle | **PASS** | Verified `provider-select`, `mode-select`, `length-select`, `cancel-btn`, `context-preview`, `key-error` in served HTML. |
| Workspace snapshot & bounded file excerpt (`../SKILL.md` traversal fail-closed) | Compiled Stdio Bundle | **PASS** | Valid excerpt succeeds; traversal rejected with `isError: true`. |
| Fail-closed unconfigured provider (`btw_ask` with `openrouter`, no key) & `btw_cancel` no-op | Compiled Stdio Bundle | **PASS** | Returns `missing_api_key` without NVIDIA fallback; `btw_cancel` returns `not_found`. |
| Timeout, SDK `extra.signal`, `btw_cancel`, concurrency races, atomic `0o600` + symlink rejection, XSS Markdown, prompt isolation | Automated (`node:test`) | **PASS** | Verified deterministically in `42/42` test suite. |
| Live Antigravity side-pane rendering (`aux_pane` / `global`), `app.sendMessage()` promotion, `getHostCapabilities()?.message`, `Escape`/clipboard | Live Host UI | **BLOCKED** | Agent cannot drive or inspect the Antigravity MCP App side-pane iframe; requires interactive human verification after restarting `btw_btw`. |
| Live `${PLUGIN_DATA}` persistence & `process.cwd()` inside Antigravity host | Live Host UI | **BLOCKED** | Requires live Antigravity plugin restart (`btw_btw` currently reflects pre-edit session metadata in `open_btw.json`). |
| Live keyed provider inference (NVIDIA NIM, OpenRouter, Hugging Face) | Live Provider API | **NOT RUN** | No live paid/keyed API calls executed; mocked `fetch()` only. |

---

## 4. Defects & Observations

- **OBS-01 (Host Restart Needed):** `~/.gemini/antigravity/mcp/btw_btw/open_btw.json` in the current Antigravity session still shows the initial `open_btw` description from before Phase 1–4 edits. Antigravity must restart `btw_btw` (or reload window) before human UI testing of the new `dist/server.cjs` and `dist/app.html`.
- **OBS-02 (Pre-existing Untracked Artifact — Historical):** `diff_output.txt` was untracked at the repository root from Phase 0 at the time of this report (`2026-12-06`). It is no longer present in the working tree as of `2026-12-29`.

---

## 5. Release Recommendation

**Conditional / Pending Interactive Host QA:** All automated, security, contract, build, and compiled stdio-bundle checks **PASS**, with **zero** known code defects. However, `AC-P5-01` and `AC-P5-02` live side-pane UI checks (`app.sendMessage()`, clipboard, `${PLUGIN_DATA}`, `aux_pane`/`global` rendering) are **BLOCKED** from automated agent inspection.

**Recommended Next Step:** Restart `btw_btw` in Antigravity, complete the short human interactive checklist (open `aux_pane`, save a test key, test `Snapshot` + context preview, test `Send to main chat`, test `Copy`/`Escape`), and then proceed to Phase 6 (Release Readiness) upon explicit user approval.

---

## 6. EEP Pilot Observations

- **Compiled-Bundle Stdio Gate:** Spawning `dist/server.cjs` via `StdioClientTransport` caught integration confidence that `InMemoryTransport` against `src/server.ts` alone does not prove (e.g., esbuild CJS bundling, `require.main === module`, and `dist/app.html` asset loading).
- **Honest Blocked-State Reporting:** Explicitly separating `Compiled Stdio Bundle: PASS` from `Live Host UI: BLOCKED` prevents false release confidence when an agent cannot interact with a host-rendered iframe.

---

## 7. Phase 5 Remediation Addendum — Right-Side Split-Screen UX

**Date:** 2026-12-06

### 7.1 Root-Cause Diagnosis
- Per Antigravity's `mcp-app-development` specification, `open_btw` previously declared **both** `{ type: 'aux_pane' }` (right-side split-screen) and `{ type: 'global' }` (full-page left-sidebar view where `message` and `updateModelContext` capabilities are absent).
- Host presentation (full-page vs right-side split-screen) is controlled exclusively by Antigravity's `com.google.antigravity/ui.entrypoints`, not by BTW's CSS ("In the side pane and global view the frame fills its container and ignores reported sizes").
- Opening BTW from the `global` entrypoint caused BTW to take over the entire chat window.

### 7.2 Correction & Playwright Verification
- **Entrypoint Fix (`plugin/src/server.ts`):** Removed `{ type: 'global', title: 'BTW Side-Chat' }` from `open_btw`, retaining only `{ type: 'aux_pane', title: 'BTW Side-Chat' }`.
- **Narrow Side-Pane CSS Fix (`plugin/build.mjs`):** Added `flex-wrap: wrap`, `min-width: 0`, and `overflow-x: hidden` after Playwright caught a `339px > 320px` horizontal overflow in `.key-row` / `input[type="password"]` at `320px` pane width.
- **Playwright Browser Test (`plugin/test/ui/browser-layout.test.ts`):** Added `playwright-core` (`devDependency`) running headless `/usr/bin/google-chrome` against `dist/app.html` inside a simulated split-screen `<iframe>` host (`1280x800` and `900x700` resize). Verifies side-by-side coexistence, zero horizontal overflow at `320px`, key save, provider/mode selection, Markdown rendering, and `Send to main chat` `postMessage` promotion. **Scope note:** Playwright verifies `dist/app.html` in a mock host shell, **not** the live Antigravity host UI.
- **Post-Remediation Checks:**
  - `cd plugin && npm run build` -> **PASS** (exit `0`).
  - `cd plugin && npm run typecheck` -> **PASS** (exit `0`).
  - `cd plugin && npm test` -> **PASS** (`43/43` passed, 0 failed, 0 skipped, `1604.92ms`).

### 7.3 Live Antigravity Interactive Validation Checklist (Pending Human QA)

After restarting `btw_btw` in Antigravity MCP Servers settings (and opening BTW from the right-side pane `+` menu or `open_btw`), verify each item separately:

| Scenario | Catalogue vs Inference | Current Status |
| --- | --- | --- |
| Right-side split-screen rendering (`aux_pane` only, no full-page takeover) | Host UI | **PASS (Live Host)** — user opened BTW in right-side `aux_pane` and promoted reply into primary chat |
| Primary Antigravity conversation visibility & usability while BTW is open | Host UI | **PASS (Live Host)** — `[From /btw side-chat]` delivered to active primary conversation via `app.sendMessage()` |
| NVIDIA NIM live inference (distinguished from `/models` catalogue visibility) | Live Inference | **PASS (Live Host)** — Nemotron 3.5 answer generated and promoted |
| OpenRouter live inference (distinguished from `/models` catalogue visibility) | Live Inference | **NOT RUN / PENDING USER CONFIRMATION** |
| Hugging Face live inference (distinguished from `/models` catalogue visibility) | Live Inference | **NOT RUN / PENDING USER CONFIRMATION** |
| Copy answer & Copy code buttons (`navigator.clipboard.writeText`) | Host UI | **PENDING USER CONFIRMATION** |
| Context preview, source labels, redaction & external notice | Host UI | **PENDING USER CONFIRMATION** |
| Keyboard shortcuts (`Enter`, `Shift+Enter`, `Escape`) & Cancel/Retry lifecycle | Host UI | **PENDING USER CONFIRMATION** |

### 7.4 Additional EEP Pilot Observations
- **Host Metadata vs CSS:** Diagnosing host-capability docs (`mcp-app-development`) before editing CSS prevented a futile CSS-only workaround for a host entrypoint issue (`global` vs `aux_pane`).
- **Real Browser Overflow Catch:** Running Playwright at `320px` pane width caught an intrinsic `input[type="password"]` overflow (`339px`) that pure Node controller tests could not detect.


---

## 8. Human-Verified Antigravity Runtime QA

**Date:** 2026-12-06  
**Attribution:** Results below reflect manual interactive observations reported by the user in the live Google Antigravity host. They are **not** independently verified by automated tests.

| Scenario | Evidence Basis | Status | Notes |
| --- | --- | --- | --- |
| BTW opens in right-side auxiliary pane (`aux_pane`) | User manual observation | **USER-VERIFIED PASS** | Confirmed opening in right-side auxiliary pane. |
| Primary conversation remains visible and usable | User manual observation | **USER-VERIFIED PASS** | Primary chat stayed visible and interactive alongside BTW. |
| BTW no longer takes over full chat window | User manual observation | **USER-VERIFIED PASS** | Full-window takeover resolved after removing `global` entrypoint. |
| NVIDIA NIM live inference | User manual observation | **USER-VERIFIED PASS** | Live inference succeeded (also observed via promoted `[From /btw side-chat]` reply). |
| Copy response button | User manual observation | **USER-VERIFIED PASS** | Response copy action confirmed working in live host. |
| Model catalog visibility (NVIDIA, OpenRouter, Hugging Face) | User manual observation | **USER-VERIFIED PASS** | Catalog lists models for all three providers; does **not** imply live inference for OpenRouter or Hugging Face. |
| OpenRouter live inference | Not yet executed | **PENDING** | Do not infer from catalog visibility; requires live inference test with key. |
| Hugging Face live inference | Not yet executed | **PENDING** | Do not infer from catalog visibility; requires live inference test with key. |
| Copy code button (`<pre>`), context preview/redaction/external notice, keyboard shortcuts (`Enter`/`Shift+Enter`/`Escape`), Cancel/Retry lifecycle | Not yet reported | **PENDING** | Outstanding Phase 5 interactive checks. |

---

## 9. P0 + P1 Remediation Addendum (2026-12-28)

**Attribution:** Automated local verification and code remediation executed against `docs/phase-0-baseline-review` (`ff7f7cb`, uncommitted local working tree). Phase 5 remains **pending live Antigravity host acceptance** — automated tests and mock-host browser checks do **not** constitute live-host acceptance.

- **Detailed Report:** `docs/engineering/PHASE_5_P0_P1_REMEDIATION_REPORT.md`
- **Summary of Fixes:**
  - **P0 (High):** Closed unchecked manual context transmission bypass in `plugin/src/ui/state.ts` (gated legacy `params.context` fallback on `state.contextItems.length === 0`) and `plugin/src/app.ts` (removed raw `context: el.contextBox.value.trim()` argument so `state.contextItems` is authoritative).
  - **P1:** Hardened `writeStoredProviderApiKey()` in `plugin/src/config/credentials.ts` to reuse `readConfigObject()` and fail closed on malformed JSON, non-object JSON, non-regular files, symlinks, and insecure (non-`0o600`) permissions; preserved `provider: activeProvider` in `lastFailedRequest` on transport exceptions in `plugin/src/ui/state.ts`; removed dead `toToolError_keep_placeholder()` in `plugin/src/server.ts`; replaced hardcoded `'nvidia'` error attribution in `plugin/src/providers/registry.ts` and `btw_read_file_excerpt` (`toLocalToolError()`); updated stale NVIDIA-only app descriptions in `plugin/src/server.ts` and `plugin/src/app.ts`; deduplicated `FALLBACK_CHAT_MODELS` into browser/Node-safe `plugin/src/providers/nvidia-models.ts`.
- **Verification Status (2026-12-28):**
  - `npm run typecheck` -> **PASS** (exit `0`, 0 errors)
  - `npm test` -> **PASS** (**49/49**, 0 failed, 0 skipped, `1901.03ms`)
  - `npm run build` (x2) -> **PASS**, byte-for-byte reproducible:
    - `plugin/dist/server.cjs`: `9e6a843e81613cc1eb829c43f2bd3516c0f16bcc14c4f4cea9a6a67e92a3513b` (`1420685` bytes)
    - `plugin/dist/app.html`: `21a6e934e58c1993c29491633922cf0e6b50fff9654c526cc9e4adfda2ac0fe1` (`697756` bytes)
  - `git diff --check` -> **PASS** (exit `0`)
- **Still Pending / Blocked (Not Verified in This Task):**
  - Live Antigravity `aux_pane` checks: manual context selected/unchecked, redacted preview & external-transmission disclosure, workspace snapshot, cancel/retry lifecycle (incl. provider preservation), copy-code, `Enter`/`Shift+Enter`/`Escape`.
  - OpenRouter live inference (**PENDING** — no paid/keyed calls performed).
  - Hugging Face live inference (**EXTERNALLY BLOCKED** by account/credit requirements).

---

## 10. F-01 Follow-Up Addendum — Outbound Context Exclusion Integration Test (2026-12-28)

- **Finding:** F-01 (from independent P0/P1 remediation audit) — controller-level tests intercepted `callServerTool` arguments but did not prove exclusion of unchecked manual context from the serialized outbound HTTP request body.
- **Outcome:** Test-only change (zero production code defects found; zero production files modified). Added `F-01 regression: createBtwUiController -> btw_ask -> fetchImpl excludes unchecked manual context and includes selected context in serialized HTTP body` in `plugin/test/unit/context.test.ts`.
- **Execution Path & Interception Point:** `createBtwUiController` → `sendQuestion()` → `callServerTool('btw_ask')` → `InMemoryTransport` → real `btw_ask` handler → `buildChatMessages()` → NVIDIA provider adapter → injected `spyFetch` (`init.body`).
- **Scenarios Verified (passed immediately on first run, `8.31ms` focused / `10.02ms` full suite):**
  - Scenario A (unchecked manual context, even with legacy `params.context`): `F01_UNCHECKED_MANUAL_SECRET_7f92` absent from serialized `init.body`.
  - Scenario B (selected manual context): `F01_SELECTED_MANUAL_CONTEXT_31ac` present inside `<untrusted_context>` in the last `user` message of serialized `init.body`.
  - Scenario C (unchecked manual + selected workspace snapshot): `F01_UNCHECKED_MANUAL_SECRET_7f92` absent and `F01_SELECTED_WORKSPACE_CONTEXT_9c4e` present in serialized `init.body`.
- **Verification (2026-12-28):**
  - Focused `node --test test/unit/context.test.ts` -> **PASS** (6/6, exit `0`)
  - Context + server integration -> **PASS** (11/11, exit `0`)
  - `npm test` -> **PASS** (**50/50**, 0 failed, 0 skipped, exit `0`, `1867.46ms`)
  - `npm run typecheck` -> **PASS** (exit `0`, 0 errors)
  - `npm run build` -> **PASS** (exit `0`; hashes unchanged: `server.cjs` `9e6a843e81613cc1eb829c43f2bd3516c0f16bcc14c4f4cea9a6a67e92a3513b`, `app.html` `21a6e934e58c1993c29491633922cf0e6b50fff9654c526cc9e4adfda2ac0fe1`)
  - `git diff --check` -> **PASS** (exit `0`)
- **Still Open (Unchanged):** F-02 direct-controller retry-state edge case, live Antigravity `aux_pane` QA, OpenRouter live inference (**PENDING**), and Hugging Face live inference (**EXTERNALLY BLOCKED**).

---

## 11. F-02 Investigation & Remediation Addendum — `lastFailedRequest.context` (2026-12-28)

- **Finding:** F-02 — direct-controller `lastFailedRequest.context` edge case (**P0 security-boundary defect**).
- **Root Cause:** `plugin/src/ui/state.ts` stored raw `context: params.context` inside `state.lastFailedRequest` on both retryable `result.isError` and transport-exception `catch` branches, even when `hasContextItems` suppressed it during the failed request. If a direct `createBtwUiController` caller removed all `contextItems` before invoking `retryLastRequest()`, the stale `lastFailedRequest.context` re-entered `sendQuestion()` and crossed the serialized HTTP `fetch()` boundary. In addition, `selectedContext` previously used `item.selected !== false`, allowing missing/ambiguous `selected` values to pass.
- **Triggering Sequence Reproduced (RED):** `ctrl.setManualContext(marker)` → `ctrl.toggleContextItem('manual')` → failing `sendQuestion({ question, context: marker })` (HTTP 500) → `ctrl.removeContextItem('manual')` → `ctrl.retryLastRequest()` → serialized `init.body` contained `F02_UNCHECKED_CONTEXT_SECRET_a19d` (`true !== false`).
- **Implementation Decision:** Minimal production fix in `plugin/src/ui/state.ts`:
  - Removed `context?: string` from `UiState['lastFailedRequest']` and from both error/catch assignments.
  - Updated `retryLastRequest()` to forward only `{ question, model, provider }` so retries evaluate current `state.contextItems` fresh and never restore historical `params.context`.
  - Tightened `sendQuestion()` and `getContextPreview()` to require explicit `item.selected === true` (fail closed on missing/ambiguous `selected`).
- **Test Evidence:** Added `F-02 regression: lastFailedRequest and retry never reintroduce unchecked, removed, historical, or ambiguous context into serialized HTTP body` in `plugin/test/unit/context.test.ts` (covers HTTP 500 retry, transport-exception retry, no implicit restoration of historical legacy `params.context`, deselecting previously selected manual context before retry while keeping selected snapshot in `<untrusted_context>`, repeated failure/retry isolation, ambiguous `selected: undefined` fail-closed in preview and HTTP body, and separate controller isolation).
- **Verification (2026-12-28):**
  - Focused `node --test test/unit/context.test.ts` -> **PASS** (7/7, exit `0`, `268.88ms`)
  - Context + server integration -> **PASS** (12/12, exit `0`, `304.18ms`)
  - `npm test` -> **PASS** (**51/51**, 0 failed, 0 skipped, exit `0`, `1877.35ms`)
  - `npm run typecheck` -> **PASS** (exit `0`, 0 errors)
  - `npm run build` (x2) -> **PASS**, byte-for-byte reproducible:
    - `plugin/dist/server.cjs`: `9e6a843e81613cc1eb829c43f2bd3516c0f16bcc14c4f4cea9a6a67e92a3513b` (`1420685` bytes)
    - `plugin/dist/app.html`: `9b51211eafbed49b9c5550cd4d2a34512b60732c91e7cef23c55141803057362` (`697821` bytes)
  - `git diff --check` -> **PASS** (exit `0`)
- **Limitations & Still Open:** Uses `InMemoryTransport` and injected `spyFetch` (NVIDIA adapter path); live Antigravity `aux_pane` QA, OpenRouter live inference (**PENDING**), and Hugging Face live inference (**EXTERNALLY BLOCKED**) remain open. Note: direct legacy `sendQuestion({ question, context })` remains supported only for non-retry calls when `state.contextItems` is empty; retries never replay historical `params.context`.

---

## 12. Stitch UI Refinement Implementation Addendum (2026-12-28)

- **Reference Archive:** `stitch_axiom_developer_workspace_redesign.zip` (8 approved screens + `axiom_design_system.md`), extracted outside the repo.
- **Visual Direction:** Dark obsidian surface elevation (`#0A0E14`–`#31353C`), Electric Cobalt primary (`#ADC6FF` / `#4D8EFF`), Sky Cyan secondary (`#7BD0FF`), selective transparency on header/composer/floating model popover, restrained motion (`100–220ms`) with `prefers-reduced-motion: reduce`, crisp inline Lucide-style SVGs (`plugin/src/ui/icons.ts`), and zero external CDN/font/JS dependencies.
- **Files Created / Modified:**
  - Created: `plugin/src/ui/icons.ts`, `plugin/src/ui/styles.css`.
  - Modified: `plugin/build.mjs`, `plugin/src/app.ts`, `plugin/src/ui/state.ts` (display-only `Turn` error/timestamp metadata; zero changes to F-01/F-02 selection/retry logic), `plugin/test/ui/browser-layout.test.ts`.
  - Unchanged: `plugin/src/server.ts`, `plugin/src/config/*`, `plugin/src/context/*`, `plugin/src/providers/*`, `plugin/src/ui/markdown.ts`, `plugin/dist/server.cjs` (exact SHA-256 unchanged: `9e6a843e81613cc1eb829c43f2bd3516c0f16bcc14c4f4cea9a6a67e92a3513b`).
- **Verification Results (2026-12-28):**
  - `npm run typecheck` -> **PASS** (exit `0`, 0 errors)
  - `npm run build` (x2) -> **PASS**, byte-for-byte reproducible:
    - `plugin/dist/server.cjs`: `9e6a843e81613cc1eb829c43f2bd3516c0f16bcc14c4f4cea9a6a67e92a3513b`
    - `plugin/dist/app.html`: `7d1473bf6b98eafebdaae1193bfa50af14fff8c9ae615c333023f8d49771e153`
  - `npm test` -> **PASS** (**52/52**, 0 failed, 0 skipped, `3856.82ms`), including F-01, F-02, and two Playwright headless Chrome suites (320/360/390/420px overflow, long code-block independent horizontal scroll, popover bounds, Context Browser pending+Done, Settings key masking+reveal, keyboard `Escape`, `prefers-reduced-motion: reduce`, Submitting/Stop/Cancelled, and Loading/Error mutual exclusion).
  - `git diff --check` -> **PASS** (exit `0`).
- **Real Bugs Caught & Fixed During Playwright QA:**
  1. `syncComposerUi()` previously rewrote `el.sendBtn.innerHTML` on `#prompt-input` blur, cancelling real mouse clicks on `Ask`; fixed by initializing static button markup once and updating dynamic labels only on state transitions.
  2. `updateKeyUi()` auto-opened Settings before host `ontoolresult` arrived and hijacked the Model Selector popover when switching to an unconfigured provider; gated auto-open on `hasReceivedToolResult` and first missing-key load only.
- **Still Open / Not Verified in This Task:** Live Antigravity native `aux_pane` visual/interaction QA, OpenRouter live inference (**PENDING**), and Hugging Face live inference (**EXTERNALLY BLOCKED**).

---

## 13. Axiom Display-Name Rename Addendum (2026-12-28)

- **Scope (`HOLD SCOPE`, `/plan-ceo-review` D2=A, D3=A):** Renamed user-visible branding from `BTW Side-Chat` to `Axiom` across plugin manifest (`displayName: "Axiom"`, `logo: "assets/logo.svg"`), MCP server/tool/resource display titles (`name: 'axiom'`, `Axiom App`, `Axiom`, `Ask Axiom`, `Cancel Axiom Request`, `aux_pane` title `Axiom`), OpenRouter `X-Title: 'Axiom'`, UI `App({ name: 'Axiom' })`, promoted provenance prefix (`[From Axiom]\n`), HTML `<title>`/closed-screen/settings footer, active tests, and `README.md` (`open Settings`).
- **Preserved Invariants:** Internal slug `name: "btw"`, `~/.gemini/config/plugins/btw` symlink, `~/.gemini/antigravity/plugin_data/btw/config.json`, `ui://btw/app.html`, `open_btw`, `btw_*` tool IDs, `SYSTEM_INSTRUCTION` `(/btw)` (`plugin/src/server.ts`), `F-01`, `F-02`, and `DEC-02`. Historical quotes above remain dated records for audit integrity.

---

## 14. Pre-Publication Reconciliation Addendum (`PRR-001`, 2026-12-29)

- **Privacy scrub:** Replaced absolute local path with username at `OBS-01` (`~/.gemini/antigravity/mcp/btw_btw/open_btw.json`).
- **Historical artifact status:** `diff_output.txt` (noted in `PHASE_1_INTEGRATION_REVIEW.md`, `OBS-02` above, and `PHASE_5_P0_P1_REMEDIATION_REPORT.md` §14) was present during earlier runs but is **no longer present** in the working tree as of `2026-12-29`.
- **Stable code references:** Prefer function/symbol references over fragile line numbers:
  - Untrusted context wrapper (`</untrusted_context>`): `buildChatMessages()` in `plugin/src/server.ts` (currently line `193`; previously cited as `189` on the evidence branch).
  - Read-only Git hardening flags (`core.fsmonitor=false`, `core.hooksPath=/dev/null`, `--no-optional-locks`, `GIT_OPTIONAL_LOCKS=0`): `runReadOnlyCmd()` in `plugin/src/server.ts`.
  - Fail-closed selection (`item.selected === true`): `assembleContextBudget()` in `plugin/src/context/budget.ts` and `sendQuestion()` / `getContextPreview()` in `plugin/src/ui/state.ts`.
  - Side-channel system instruction (`(/btw)`): `SYSTEM_INSTRUCTION` in `plugin/src/server.ts` (currently line `58`; previously cited as `54`).
- **C4 regression coverage:** Added dedicated observable regression test `Review CRITICAL C4 regression: btw_workspace_snapshot disables core.fsmonitor, core.hooksPath, and optional locks` in `plugin/test/integration/mcp-server.test.ts` (tests both real Git `core.fsmonitor` execution prevention with a negative control and OS process-boundary `argv`/`GIT_OPTIONAL_LOCKS` inspection). Zero production code changes were required.
- **Evidence-branch accuracy:** `evidence/axiom-project-intelligence` (`958a45968299b4e10a6b6c8f2a7596e10a4ac95c`, branched from `origin/main` `11bd0029…`) holds documentation only and explicitly describes the **uncommitted Snapshot B** on top of `ff7f7cb8…` — not `origin/main`. Note that the 6 historical reports committed on that branch had trailing whitespace/blank lines normalized (`diff -uBbw` empty; raw SHA-256 differs from working-tree copies, so they are content-equivalent rather than byte-for-byte identical).
- **Approved architecture source of truth:** `PRJ-01`–`PRJ-12`, `ADR-01`–`ADR-12`, and `AXIOM-PRJ-ARCH-002` are approved architecture materials maintained externally in **Notion** (not mirrored in this repository).
- **Project Intelligence status:** **Phase 1 Project Intelligence is NOT IMPLEMENTED** in this product snapshot (no permanent hooks, canonical repo ID, or Active/Pinned UI selector).
- **Required follow-up on `evidence/axiom-project-intelligence` (not edited here; branch switching prohibited):** Update `AXIOM_PROJECT_INTELLIGENCE_EVIDENCE.md` in a future addendum to clarify (a) `open_btw.json` description reflects the provider-neutral update (`21:48:44`) rather than pre-rename text, (b) `"verbatim"` → whitespace-normalized content-equivalent, (c) `server.ts:189` → `buildChatMessages()` / `server.ts:193`, (d) C4 now has a dedicated regression test (`57` tests total), (e) `diff_output.txt` is absent, and (f) pin verification logs to the published product commit SHA once committed.

---

## 15. Local Corrective Batch Reconciliation Addendum (2026-12-29)

*Historical sections §1–§14 above remain intact as dated records. In particular, §1–§13 reflect earlier snapshots (`42/42` → `52/52`) and the published `publication/axiom-v1` baseline (`e4e6fbb39e45ebc9202aa6ef432faa13b2ce839d`) passed `57/57` tests (addendum published on `origin/evidence/axiom-project-intelligence` @ `eb399cd3…`, which is **not** modified in place).*

- **Subsequent local uncommitted corrective batch (locally rebuilt into `plugin/dist/` reproducibly; NOT committed or commit-pinned):**
  - **P1-01:** Credential-path filtering in `collectWorkspaceSnapshot().modified_files` (`plugin/src/context/snapshot.ts`, `plugin/test/unit/context.test.ts`).
  - **P1-02:** Explicit workspace-root provenance model & resolver (`plugin/src/context/provenance.ts`, `snapshot.ts`, `server.ts`, `plugin/test/unit/provenance.test.ts`). Does **not** implement Project Intelligence `PRJ` Phase 1.
  - **P2-01:** Centralized `<untrusted_context>` delimiter escaping (`plugin/src/context/budget.ts`, `plugin/test/unit/trust-boundary.test.ts`).
  - **P2-02 + Task A:** `O_NONBLOCK` + `fstatSync(fd)` + bounded reads (`plugin/src/context/path-safety.ts`, `plugin/src/config/credentials.ts`) and `16 KiB` / `16 KiB + 1` boundary verification (`plugin/test/unit/file-read-hardening.test.ts`).
  - **Task B:** Provider-by-provider external-transmission disclosure (`plugin/src/ui/state.ts`, `plugin/src/app.ts`, `README.md`, `plugin/test/unit/external-transmission.test.ts`).
- **Latest local verification (uncommitted working tree, locally generated evidence — NOT commit-pinned):** **`72/72` pass** against rebuilt `dist/`, `tsc --noEmit` exit `0`, `git diff --check` exit `0`. Two consecutive clean builds produced byte-for-byte identical outputs (`server.cjs` `9683603be1fc5b1734ce4657f14118ef21aba7aad7be3be29d467bafa00e2df8` / `1429781` B, `app.html` `228aed38ef5aef70d2a8ef39deb1b60ece42077202a48197bb8771a52efe39d4` / `787755` B), distinct from the previously published baseline distribution on `e4e6fbb3…` (`server.cjs` `c3425659…` / `1425403` B, `app.html` `7c0e9571…` / `787127` B).
- **Full acceptance-criteria reconciliation matrix:** See [ACCEPTANCE_CRITERIA.md](ACCEPTANCE_CRITERIA.md) (`Acceptance Criteria Reconciliation Addendum (2026-12-29)`).
- **Still pending / unverified:** commit/publication and commit-pinned re-verification of the corrective batch, GitHub-hosted CI (not yet verified), live `aux_pane` visual QA (`UNVERIFIED`), OpenRouter live inference (`UNVERIFIED`), Hugging Face (`EXTERNALLY BLOCKED`), Phase 0 Tests C/E/F (`UNVERIFIED`), Project Intelligence `PRJ` Phase 1 (`NOT IMPLEMENTED`), and remaining deferred informational / TOCTOU / consent-gate limitations.





