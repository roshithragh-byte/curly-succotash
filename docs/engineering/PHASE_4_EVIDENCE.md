# Phase 4 Completion & EEP Pilot Evidence — BTW Engineering Sidecar

**Date:** 2026-12-06  
**Phase:** Phase 4 — Small, High-Value UX Improvements  
**Branch:** `docs/phase-0-baseline-review` (uncommitted local state)

---

## 1. Scope Delivered

1. **Prompt Presets & Answer Length (`server.ts`, `ui/state.ts`, `app.ts`, `build.mjs`):**
   - Added `PromptPreset` (`quick` default, `explain`, `debug`, `review`, `compare`, `research`, `workspace`) and `AnswerLength` (`concise` default, `standard`, `detailed`) selectors.
   - Server applies preset/length directives in `buildChatMessages()` system instructions without weakening untrusted-context isolation.
2. **Favorites, Recents & Verified Capability Badges (`ui/state.ts`, `app.ts`, `build.mjs`):**
   - Added per-provider `favoriteModels` (`★`/`☆` toggle) and `recentModels` (last 5 used) ordering in `#model-select`.
   - Added `#model-badges` displaying context length, `vision`, `tools`, and `reasoning` badges **only** when `capabilitySource === 'provider_metadata'`.
3. **Copy Answer, Copy Code & Usage/Latency Indicators (`app.ts`, `build.mjs`):**
   - Added **Copy** button on assistant turns and **Copy code** button on `<pre>` code blocks using `navigator.clipboard.writeText()`.
   - Added `.msg-meta` line displaying `model · latencyMs · totalTokens` only when returned by the server/provider.
4. **Accessibility & Keyboard Shortcuts (`app.ts`, `build.mjs`):**
   - Added `aria-label` attributes on controls, `aria-live="polite"` on `#messages`, and `Escape` shortcut to cancel an in-flight request or close open panels.
5. **Deferred by Spec:** Side-by-side model comparison (`UNR-03`), free-form custom system instructions, manual session export (`UNR-02`), and streaming (all adapters report `streaming: false`) remain excluded.

---

## 2. Acceptance Matrix (`AC-P4-01`–`AC-P4-03`)

| ID | Status | Evidence |
| --- | --- | --- |
| AC-P4-01 | **PASS** | `plugin/test/ui/state.test.ts`: verifies `quick`/`concise` defaults, `setMode('debug')`/`setLength('detailed')` propagation to `btw_ask`, and `buildChatMessages()` system directives. |
| AC-P4-02 | **PASS** | `plugin/test/ui/state.test.ts`: verifies `toggleFavoriteModel()`, `recordRecentModel()`, `getOrderedModelIds()`, plus existing cancel/retry/promotion tests. |
| AC-P4-03 | **PASS** | `plugin/test/ui/state.test.ts`: verifies `getVerifiedModelBadges()` emits badges only for `provider_metadata` (never `unknown`), and `latencyMs`/`usage` are recorded when returned. |

---

## 3. Verification Commands & Results

- `cd plugin && npm run typecheck` -> **PASS** (exit `0`, `tsc --noEmit`, 0 errors).
- `cd plugin && npm test` -> **PASS** (exit `0`, `node --test test/**/*.test.ts`: 42/42 passed, 0 failed, 0 skipped, `471.81ms`).
- `cd plugin && npm run build` -> **PASS** (exit `0`, `Built dist/server.cjs and dist/app.html`).

---

## 4. Remaining Limitations & Unresolved Host Assumptions

- **DOM & Clipboard Behavior:** `navigator.clipboard.writeText()` inside the Antigravity MCP App iframe sandbox, keyboard focus/Escape handling, and responsive wrapping of `#composer` controls remain **unverified** in a live host until Phase 5 runtime QA.
- **Session-Only Favorites/Recents:** Favorites and recents are stored in-memory in `UiState` (ephemeral per panel session) to preserve the ephemeral-by-default principle.

---

## 5. EEP Pilot Process Evidence

- **Scope Discipline:** Excluded speculative UX items (model comparison, custom system prompts, export, streaming) explicitly deferred by `DECISIONS.md` and `capabilities.streaming: false`.
- **Evidence-Based UI Metadata:** Enforced `capabilitySource === 'provider_metadata'` in `ui/state.ts` so UI badges cannot drift into name-based heuristics.
