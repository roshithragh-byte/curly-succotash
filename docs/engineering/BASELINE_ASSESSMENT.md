# Baseline Assessment — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Phase:** Phase 0 — Discovery, Baseline, and Specification  
**Repository:** `https://github.com/roshithragh-byte/curly-succotash.git`  
**Branch / HEAD:** `main` at `11bd002` (`Initial commit: btw Agent Skill and NVIDIA NIM MCP App plugin`)  
**Working Tree:** Clean (no modified or untracked files prior to Phase 0 documentation)

---

## 1. Repository & Environment Inventory

| Item | Observed Value | Evidence |
| --- | --- | --- |
| Remote `origin` | `https://github.com/roshithragh-byte/curly-succotash.git` | `git remote -v` |
| Branches / Tags | `main` (`origin/main`), no tags | `git branch -a`, `git tag -l` |
| Node.js / npm | `v26.13.0` / `11.20.0` | `node -v`, `npm -v` |
| Python | `3.14.4` | `python3 --version` |
| TypeScript (`tsc`) | Not installed; no `tsconfig.json` or `typecheck` script | `npx --no-install tsc --version` |
| `@modelcontextprotocol/sdk` | `1.32.2` | `plugin/node_modules/@modelcontextprotocol/sdk/package.json` |
| `@modelcontextprotocol/ext-apps` | `2.0.4` | `plugin/node_modules/@modelcontextprotocol/ext-apps/package.json` |
| `zod` | `4.6.7` | `plugin/node_modules/zod/package.json` |
| `esbuild` | `0.28.2` (devDependency) | `plugin/node_modules/esbuild/package.json` |
| Antigravity plugin symlink | `~/.gemini/config/plugins/btw -> .../btw/plugin` | `ls -la ~/.gemini/config/plugins/btw` |
| Antigravity skill symlink | Not present at `~/.gemini/antigravity/skills/btw` | `ls -la ~/.gemini/antigravity/skills/btw` |

---

## 2. Verified Capabilities

1. **Agent Skill (`SKILL.md`, `references/output-formats.md`, `scripts/snapshot_context.py`):**
   - Defines a read-only, hyper-concise `/btw` protocol for side questions.
   - `scripts/snapshot_context.py` collects `cwd`, `git_branch`, up to 15 `git status --short` lines, and up to 25 top-level directory entries with a 3-second subprocess timeout.
2. **Antigravity MCP App Plugin (`plugin/`):**
   - `plugin/plugin.json` and `plugin/mcp_config.json` configure the `btw` stdio MCP server (`node ${PLUGIN_ROOT}/dist/server.cjs --data_dir=${PLUGIN_DATA}`).
   - `plugin/build.mjs` bundles `src/server.ts` into `dist/server.cjs` (CJS, `node20`) and `src/app.ts` into a single-file `dist/app.html` (IIFE, `es2022`, minified). Both `dist/` artifacts are tracked in Git and rebuild cleanly with zero diff.
   - `open_btw` registers Antigravity UI entrypoints (`aux_pane` and `global`) pointing to `ui://btw/app.html`.
   - `btw_list_models`, `btw_ask`, `btw_set_key`, and `btw_workspace_snapshot` are marked `visibility: ['app']` so they are hidden from the primary conversation model.
   - NVIDIA NIM integration supports live `/v1/models` discovery (5s timeout, 16-model fallback list) and `/v1/chat/completions` (`temperature: 0.3`, `max_tokens: 2048`).
   - API key lookup checks `NVIDIA_API_KEY`, `NGC_API_KEY`, then `${dataDir}/config.json` (written with `mode: 0o600`).
   - Optional promotion (`Send to main chat`) uses `app.sendMessage()` when `getHostCapabilities()?.message` is truthy.

---

## 3. Verified Defects & Gaps

| ID | Severity | Finding | Location |
| --- | --- | --- | --- |
| DEF-01 | High | `npm test` is a failing placeholder (`echo "Error: no test specified" && exit 1`). Zero automated tests exist. | `plugin/package.json:7` |
| DEF-02 | High | `btw_ask` `fetch()` to `/chat/completions` has no timeout and no `AbortController` cancellation path. | `plugin/src/server.ts:286-298` |
| DEF-03 | High | No `tsconfig.json` or `typecheck` script; `tsc` is not installed, so type errors are only caught if `esbuild` syntax-parses fails (esbuild strips types without typechecking). | `plugin/package.json` |
| DEF-04 | Medium | `history` in `app.ts` and `btw_ask` is unbounded; full `priorHistory` is re-sent on every turn without message count or byte/token limits. | `plugin/src/app.ts:30,183-201`, `plugin/src/server.ts:236-243,270-277` |
| DEF-05 | Medium | `promoteBtn` sets `disabled = true` and `textContent = 'Sent'` optimistically *before* `await app.sendMessage(...)` resolves. | `plugin/src/app.ts:145-157` |
| DEF-06 | Medium | `formatText()` uses naive regexes after partial HTML escaping (misses `'`); nested code blocks/inline code/bold can produce broken HTML; links/lists/headings are unsupported. | `plugin/src/app.ts:62-77` |
| DEF-07 | Medium | `isChatModel()` relies on substring matching against `NON_CHAT_PATTERNS`, which can misclassify models and provides no capability metadata (context window, vision, tools, streaming). | `plugin/src/server.ts:15-25,103-106` |
| DEF-08 | Medium | `btw_set_key` accepts any non-empty string (`z.string().min(1)`) without format validation, `fs.writeFileSync(..., { mode: 0o600 })` does not tighten permissions on existing `config.json`, writes are non-atomic, symlinks are not rejected, and `getNvidiaApiKey()` silently swallows malformed JSON. | `plugin/src/server.ts:67-86,355` |
| DEF-09 | Medium | `btw_workspace_snapshot` and `snapshot_context.py` perform no secret redaction on modified filenames or paths and provide no context preview/redaction pipeline before external transmission. | `plugin/src/server.ts:384-404`, `scripts/snapshot_context.py` |
| DEF-10 | Low | `open_btw` tool description and UI strings hardcode "NVIDIA NIM" / "free NVIDIA endpoint", which will become inaccurate once OpenRouter and Hugging Face are added. | `plugin/src/server.ts:142,171`, `plugin/src/app.ts:123-124` |

---

## 4. Baseline Command Summary

- `ls -la ~/.gemini/config/plugins/btw` → **PASS** (exit code `0`, symlink exists).
- `ls -la ~/.gemini/antigravity/skills/btw` → **FAIL** (exit code `2`, `No such file or directory`).
- `cd plugin && npm test` → **FAIL** (exit code `1`, `"Error: no test specified"`).
- `cd plugin && node build.mjs` → **PASS** (exit code `0`, `Built dist/server.cjs and dist/app.html`, `git status -s` clean).
- `python3 scripts/snapshot_context.py` -> **PASS** (exit code `0`, valid JSON snapshot).
- Typecheck (`tsc`) → **BLOCKED** (`tsc` not installed; no `tsconfig.json`).
- Antigravity live runtime QA → **NOT RUN** (deferred to Phase 5 runtime verification; no live host automation in Phase 0).

---

## 5. Unknowns

1. Exact runtime behavior of `app.sendMessage()`, `app.getHostCapabilities()?.message`, and `app.onhostcontextchanged` inside the current Google Antigravity host build (cannot be verified by static inspection alone).
2. Whether `@modelcontextprotocol/ext-apps` (`v2.0.4`) and the Antigravity host propagate MCP `notifications/cancelled` when the iframe cancels an in-flight `app.callServerTool()` call, or whether an explicit `btw_cancel` tool is required.
3. Whether Antigravity passes `${PLUGIN_DATA}` consistently across `aux_pane` and `global` entrypoints, and what `process.cwd()` resolves to when `btw_workspace_snapshot` runs inside Antigravity.
4. Identity of the "Kegel" provider mentioned in `BTW — Living Product & System Prompt` (remains unresolved pending user clarification).
