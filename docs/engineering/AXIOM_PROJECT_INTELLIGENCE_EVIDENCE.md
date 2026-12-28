# Axiom — Synchronization, Verification & Project Intelligence Evidence Package

**Date:** 2026-12-29
**Repository:** `https://github.com/roshithragh-byte/curly-succotash.git`
**Evidence Branch:** `evidence/axiom-project-intelligence` (branched from `origin/main` at `11bd0029f4795b7ef6590e289f2580e0109da1e4`)

> **Important Traceability Note:** Neither `origin/main` (`11bd0029f4795b7ef6590e289f2580e0109da1e4`) nor `origin/docs/phase-0-baseline-review` (`ff7f7cb8264f4d3bac1df2d70e3def922bef1e80`) contains the Phase 1–5 implementation, Stitch UI refinement, Axiom rename, or Pre-Landing Review critical fixes yet. Those product-code changes remain **uncommitted in the local working tree** on top of `ff7f7cb` and are explicitly identified below by artifact SHA-256 hashes — **not** misrepresented as committed code on `main`.

---

## A. Repository Synchronization Report

| Field | Value | Classification |
|---|---|---|
| Local repository path | `/home/machinerg/SourceCode/Skills/btw` | **VERIFIED** |
| Remote `origin` URL | `https://github.com/roshithragh-byte/curly-succotash.git` | **VERIFIED** |
| Canonical branch (`origin/HEAD`) | `main` | **VERIFIED** |
| Local `main` commit | `11bd0029f4795b7ef6590e289f2580e0109da1e4` | **VERIFIED** |
| Remote `origin/main` commit | `11bd0029f4795b7ef6590e289f2580e0109da1e4` (already synchronized; 0 incoming commits) | **VERIFIED** |
| Active local branch | `docs/phase-0-baseline-review` | **VERIFIED** |
| Local `HEAD` commit | `ff7f7cb8264f4d3bac1df2d70e3def922bef1e80` | **VERIFIED** |
| Remote `origin/docs/phase-0-baseline-review` | `ff7f7cb8264f4d3bac1df2d70e3def922bef1e80` (already synchronized; 0 incoming commits) | **VERIFIED** |
| Remote tags | None (`git tag -l` empty) | **VERIFIED** |
| Prior `evidence/axiom-project-intelligence` | Absent locally and remotely prior to this run | **VERIFIED** |
| Synchronization method | `git fetch origin --prune --tags` (no merge/rebase/reset needed; no incoming commits) | **VERIFIED** |
| Evidence branch base | Isolated `git worktree` branched cleanly from `origin/main` (`11bd0029f4795b7ef6590e289f2580e0109da1e4`) so uncommitted product code on `docs/phase-0-baseline-review` stayed untouched | **VERIFIED** |
| Final `main` commit | `11bd0029f4795b7ef6590e289f2580e0109da1e4` (unmodified) | **VERIFIED** |
| Uncommitted local product-code working tree | `9` modified tracked files (`README.md`, `plugin/build.mjs`, `plugin/dist/app.html`, `plugin/dist/server.cjs`, `plugin/package-lock.json`, `plugin/package.json`, `plugin/plugin.json`, `plugin/src/app.ts`, `plugin/src/server.ts`) + `plugin/assets/`, `plugin/src/{config,context,providers,ui,package.json}`, `plugin/test/`, `plugin/tsconfig.json`, and `docs/engineering/PHASE_*.md` | **VERIFIED** |

---

## B. Implementation Status Report

*Statuses below reflect the **uncommitted local working tree** on top of `ff7f7cb`, **not** `origin/main` (`11bd002`).*

| Capability | Status | Evidence / Notes |
|---|---|---|
| Multi-provider adapters (`nvidia`, `openrouter`, `huggingface`) + `ProviderRegistry` | **VERIFIED (automated)** | `plugin/src/providers/*.ts`; OpenRouter/HF live inference NOT verified (no keyed calls). |
| Timeouts, `btw_cancel`, SDK `extra.signal`, bounded history/context/response caps | **VERIFIED (automated)** | `plugin/src/server.ts`, `plugin/src/config/limits.ts`, `plugin/test/integration/reliability.test.ts`. |
| Credential fail-closed storage (`0600`, `O_NOFOLLOW`, symlink rejection, atomic rename) | **VERIFIED (automated)** | `plugin/src/config/credentials.ts`, `plugin/test/unit/credentials.test.ts`. |
| Typed context preview, path safety, secret redaction (incl. linear-time private-key scanner) | **VERIFIED (automated)** | `plugin/src/context/*.ts`, `plugin/src/config/redaction.ts`, `plugin/test/unit/context.test.ts`, `redaction.test.ts`. |
| F-01 outbound serialized HTTP context exclusion | **VERIFIED (automated)** | `context.test.ts` (`createBtwUiController -> btw_ask -> fetchImpl`). |
| F-02 strict `item.selected === true` & retry isolation (UI + `assembleContextBudget`) | **VERIFIED (automated)** | `plugin/src/ui/state.ts`, `plugin/src/context/budget.ts:28`, `context.test.ts` (incl. C2 regression). |
| Approved Stitch UI refinement (8 screens, dark/light tokens, selective transparency, restrained motion, inline SVGs) | **VERIFIED (Playwright mock host)** | `plugin/src/ui/{icons.ts,styles.css}`, `plugin/src/app.ts`, `plugin/build.mjs`, `plugin/test/ui/browser-layout.test.ts`. |
| Axiom display-name rename (`displayName: "Axiom"`, `logo: "assets/logo.svg"`, `X-Title: 'Axiom'`, `[From Axiom]\n`, preserving slug `"btw"` and `btw_*` IDs) | **VERIFIED (automated)** | `plugin/plugin.json`, `plugin/assets/logo.svg`, `plugin/src/server.ts`, `openrouter.ts`, `app.ts`, `state.ts`, `build.mjs`, `README.md`. Negative grep: `0` matches in live code/manifest/dist/README. |
| 8 Pre-Landing Review CRITICAL fixes (DOM XSS in loading card, F-02 `budget.ts`, input caps + ReDoS, git `core.fsmonitor`, SSRF `redirect: 'error'` + response byte cap, Context Browser git-status prefix parsing, stale `loadModels()` race, unsaved key clear on provider switch) | **VERIFIED (automated)** | Covered in `56/56` test run (`context.test.ts`, `redaction.test.ts`, `reliability.test.ts`, `browser-layout.test.ts`). |
| **Phase 0 Host Integration (workspace identity via native hooks)** | **PARTIAL PASS (temporary diagnostic executed & cleaned up)** | Proven in live Antigravity App `2.43.1` that `SessionStart` + `PreInvocation` deliver `conversationId`, `workspacePaths`, `cwd`, `PLUGIN_DATA`, `PLUGIN_ROOT`. **Not permanently implemented.** |
| Phase 1 Project Intelligence (permanent hook, canonical repo ID, Active/Pinned UI selector) | **NOT STARTED** | Awaiting separate user approval after Phase 0 exit review. |
| Token streaming from providers | **NOT IMPLEMENTED** | UI accurately displays `Submitting...` / `Analyzing` without fake streaming counters. |
| Product-code publication to GitHub | **PENDING** | Uncommitted on local `docs/phase-0-baseline-review`; awaiting commit structure decision. |

### Verified Local Artifact Hashes (Uncommitted Build)

- `plugin/dist/server.cjs`: `c342565909d5d241242f21f8acf556e800d92ffde4c1b6808b09ab9e94a53ecd`
- `plugin/dist/app.html`: `7c0e9571b11a30b609a72b28d9e36bb28c4323b7af5d1512eb0c1d62ebda15bf`
- `plugin/plugin.json`: `40f9780044817ea7a9e5f341c5fcd8f19de9de0f8022cf717c7706a36a5022e1`
- `plugin/mcp_config.json`: `7d285f687d0b8d99cd79711e143a04483d65a60a5e9ab22a947431d760bebea3`

---

## C. Verification Report

Executed directly against `/home/machinerg/SourceCode/Skills/btw` on **2026-12-29**:

| Check | Command | Result | Details |
|---|---|---|---|
| Type check | `cd plugin && npm run typecheck` (`tsc --noEmit`) | **PASS** | Exit `0`, 0 errors |
| Full test suite | `cd plugin && npm test` (`node --test test/**/*.test.ts`) | **PASS** | **56/56 pass**, 0 fail, 0 cancelled, 0 skipped (`6936.93ms`) |
| Whitespace / conflict check | `git diff --check` | **PASS** | Exit `0` |
| Reproducible build (prior run on identical source hashes above) | `cd plugin && npm run build` (x2) | **PASS** | Identical SHA-256 across two consecutive builds (`server.cjs`: `c3425659…`, `app.html`: `7c0e9571…`) |
| Evidence doc secret scan | `grep -rnE ... docs/engineering/` | **PASS** | Only synthetic marker `nvapi-FakeTestKey12345` in QA checklist text; zero live credentials |
| Live Antigravity App `aux_pane` visual QA of latest build | Manual host inspection | **UNVERIFIED** | Running `btw_btw` metadata (`~/.gemini/antigravity/mcp/btw_btw/open_btw.json`) still shows pre-rename description until next App reload |
| OpenRouter live inference | Keyed API test | **UNVERIFIED** | Skipped (no keyed/paid inference authorized) |
| Hugging Face live inference | Keyed API test | **BLOCKED** | Externally blocked by account/credit requirements |

Key regression tests verified in the **56/56** run:
- `F-01 regression: createBtwUiController -> btw_ask -> fetchImpl excludes unchecked manual context and includes selected context in serialized HTTP body` (`15.22ms`)
- `F-02 regression: lastFailedRequest and retry never reintroduce unchecked, removed, historical, or ambiguous context into serialized HTTP body` (`14.98ms`)
- `Review CRITICAL C2 regression: assembleContextBudget excludes selected: undefined (fail-closed)` (`0.23ms`)
- `Review CRITICAL C3 & C5 regressions: btw_ask caps contextItems/history, blocks redirects, and bounds response bytes` (`6.42ms`)
- `Review CRITICAL C3 regression: redactPrivateKeyBlocks handles repeated unclosed headers without ReDoS` (`177.98ms`)
- `Playwright browser QA (mock split-screen host): ...` (`2014.76ms`)
- `Axiom UI refinement QA: 320/360/390/420px responsiveness, code block scroll isolation, popover bounds, context browser, reduced motion, and error/loading mutual exclusion` (`1717.28ms`)
- `Review CRITICAL C1/C6/C7/C8 regressions: XSS-safe loading card, git status prefix parsing, stale loadModels guard, and key input clear on provider switch` (`2362.48ms`)

---

## D. Architecture & Requirement Traceability

### Phase 0 Host Integration Diagnostic & Live Experiment (2026-12-28)

Environment (**VERIFIED**): Antigravity App **`2.43.1`** (`/snap/antigravity/102/meta/snap.yaml`, `ANTIGRAVITY_LS_VERSION=hub-2.43.1`) on Ubuntu `26.04.1 LTS` (`Linux 7.0.0-56-generic x86_64`). Installed plugin symlink: `~/.gemini/config/plugins/btw -> /home/machinerg/SourceCode/Skills/btw/plugin`.

| Finding ID | Classification | Evidence & Architectural Implication |
|---|---|---|
| `P0-HOST-01` | **CONTRADICTED** | All 3 running MCP processes (`31823`, `696080` CLI; `706546` App) report `/proc/<pid>/cwd = /home/machinerg/SourceCode/Skills/btw/plugin` (plugin root, **not** the active user workspace). `process.cwd()` must not be treated as workspace identity. |
| `P0-HOST-02` | **VERIFIED** | `open_btw` entrypoint launches pass `{}` and `getHostContext()` exposes no `conversationId` or `workspacePaths` (`mcp-app-development/SKILL.md:94-95,208-212`). |
| `P0-HOST-03` | **VERIFIED** | Temporary native plugin-root `hooks.json` (`SessionStart`, `PreInvocation`) executed in live Antigravity App `2.43.1` after reload, receiving `conversationId`, `workspacePaths`, `cwd`, `PLUGIN_DATA`, and `PLUGIN_ROOT`. |
| `P0-HOST-04` | **VERIFIED** | Two simultaneous sessions stayed strictly isolated in separate `0600` JSON files under `0700` `_phase0_diag/`: `23c9c9d1-c13c-4d3e-addd-6462bbba44ed.json` (`MyPortfolio`, `SessionStart` + `PreInvocation` `repeatCount: 6`) and `3addd225-c55e-4e01-8dbb-67aa845e13a8.json` (`Skills/btw`, `PreInvocation`). |
| `P0-HOST-05` | **VERIFIED** | Cleanup complete: `plugin/hooks.json`, `plugin/_phase0_diag_hook.cjs`, and `~/.gemini/antigravity/plugin_data/btw/_phase0_diag/` removed and verified absent. App `config.json` (`a79ff50b…`, `-rw-------`) and CLI `plugin_data/btw/` (empty) remained untouched. |
| `P0-HOST-06` | **UNVERIFIED** | Same-session workspace switching (Test C), multi-root `workspacePaths.length > 1` (Test E), and restart persistence of hook-written project state (Test F) were not triggered during the live experiment. |
| `P0-HOST-07` | **INFERRED** | Because `aux_pane` receives no owning `conversationId` while multiple sessions coexist in `${PLUGIN_DATA}`, Phase 1 project intelligence requires explicit **Active / Pinned project selection** in the Axiom UI rather than guessing a single global workspace. |

### Preserved Identifiers & Historical Evidence

- Internal identifiers preserved: `"name": "btw"` (`plugin/plugin.json`), `mcpServers.btw` (`plugin/mcp_config.json`), `~/.gemini/config/plugins/btw`, `~/.gemini/antigravity/plugin_data/btw/config.json`, `ui://btw/app.html`, `open_btw`, `btw_list_models`, `btw_ask`, `btw_cancel`, `btw_set_key`, `btw_workspace_snapshot`, `btw_read_file_excerpt`.
- Historical evidence reports preserved verbatim in this branch:
  - `docs/engineering/PHASE_1_INTEGRATION_REVIEW.md`
  - `docs/engineering/PHASE_2_EVIDENCE.md`
  - `docs/engineering/PHASE_3_EVIDENCE.md`
  - `docs/engineering/PHASE_4_EVIDENCE.md`
  - `docs/engineering/PHASE_5_EVALUATION_REPORT.md` (through §13)
  - `docs/engineering/PHASE_5_P0_P1_REMEDIATION_REPORT.md` (through §20)

---

## E. Security & Privacy Review

- **Repository access boundaries:** `path-safety.ts` blocks absolute paths, traversal, escaping symlinks, credential files (`.env`, `.env.*`, `*.key`, `*.pem`, `.git/config`, SSH keys), and binary files. Git subprocess in `server.ts` disables `core.fsmonitor`, `core.hooksPath`, and optional locks. **Gap (Informational, deferred):** `snapshot.ts:31-36` `modified_files` does not yet filter through `isExcludedCredentialPath()`.
- **Secret handling & redaction:** `credentials.ts` enforces `0600` + `O_NOFOLLOW` + atomic rename + fail-closed malformed/insecure rejection; `redaction.ts` scrubs common API keys, bearer tokens, and private keys using a linear-time scanner (no ReDoS). `Copy error log` applies `redactSecrets()`. Known limitation: pattern-based redaction is best-effort.
- **SSRF & outbound caps:** All provider `fetchImpl()` calls enforce HTTPS allowlisting + `redirect: 'error'` + `1 MiB` response body cap; `btw_ask` enforces byte/count caps on `question`, `context`, `contextItems`, and `history`.
- **Context & prompt trust boundaries:** F-01 (no unchecked context in serialized HTTP body), F-02 (`item.selected === true` enforced in both `ui/state.ts` and `context/budget.ts`, no historical `lastFailedRequest.context`), and `[From Axiom]\n` promotion provenance verified. **Gap (Informational, deferred):** literal `</untrusted_context>` delimiter escaping in `server.ts:189`/`budget.ts:40`.
- **Project & conversation isolation:** Phase 0 experiment verified per-`conversationId` `0600` records inside `0700` dir, strict App-only `PLUGIN_DATA` guard (CLI dir untouched), and zero reading of `lastUserInput` / `transcriptPath`.
- **Other deferred Informational findings (9 total from Pre-Landing Review):** `state.ts` cross-provider `keyError` guard and `selected: undefined` toggle behavior; `http.ts` JSON error non-string typing/truncation; `credentials.ts`/`path-safety.ts` `O_NONBLOCK` + `fstatSync(fd)`; stale `"Key panel"` strings in provider error messages; `snapshotBtn` error handling & `unavailableBanner` minimize visibility.

---

## F. Outstanding Work & Recommendations

1. **Publish uncommitted product code (`docs/phase-0-baseline-review`):** Decide whether to commit Phase 1–5 + F-01/F-02 + Stitch UI + Axiom rename + 8 Critical Review fixes as 1 combined commit or ordered commits, then merge/PR to `main`.
2. **Reload Antigravity App:** Confirm `btw_btw` refreshes to `c3425659…` / `7c0e9571…`, Plugins list displays **Axiom** + `assets/logo.svg`, and the removed temporary Phase 0 hook is unloaded from memory.
3. **Complete native `aux_pane` QA & live provider checks:** Verify UI rendering/interactions in live `aux_pane`; run one OpenRouter smoke check when authorized; record Hugging Face disposition (externally blocked by account/credits).
4. **Close remaining Phase 0 gaps before/during Phase 1 Project Intelligence:** Run Test C (same-session workspace switch), Test E (multi-root `workspacePaths`), and Test F (hook-state restart persistence); design Phase 1 with explicit **Active / Pinned project selection** and fail-closed freshness validation.
5. **Remediate deferred Informational review items:** Prioritize `modified_files` credential filtering (`snapshot.ts`), `</untrusted_context>` escaping (`server.ts`/`budget.ts`), and `O_NONBLOCK`/`fstatSync` hardening (`credentials.ts`/`path-safety.ts`).
