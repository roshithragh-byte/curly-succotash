# QA Baseline Report — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Phase:** Phase 0 — Discovery, Baseline, and Specification  
**Environment:** Linux, Node `v26.13.0`, npm `11.20.0`, Python `3.14.4`

---

## Executed Checks & Evidence

| Check | Command | Exit Status | Status | Output Summary |
| --- | --- | --- | --- | --- |
| Git identity & tree | `git remote -v && git status -sb && git log -n 10 --oneline --decorate` | `0` | **PASS** | `origin` = `https://github.com/roshithragh-byte/curly-succotash.git`; branch `main`; HEAD `11bd002`; working tree clean. |
| Antigravity plugin symlink | `ls -la ~/.gemini/config/plugins/btw` | `0` | **PASS** | Symlink `~/.gemini/config/plugins/btw -> .../btw/plugin` exists. |
| Antigravity skill symlink | `ls -la ~/.gemini/antigravity/skills/btw` | `2` | **FAIL** | `No such file or directory`; skill symlink not configured in Antigravity skills dir. |
| Package versions | `node -e "..."` in `plugin/` | `0` | **PASS** | `@modelcontextprotocol/sdk` `1.32.2`, `@modelcontextprotocol/ext-apps` `2.0.4`, `zod` `4.6.7`, `esbuild` `0.28.2`. |
| Typecheck (`tsc`) | `cd plugin && npx --no-install tsc --version` | Non-zero (`tsc` missing) | **BLOCKED** | `tsc: not installed`; no `tsconfig.json` or `typecheck` script in `plugin/package.json`. |
| Test suite | `cd plugin && npm test` | `1` | **FAIL** | `Error: no test specified` (placeholder script in `plugin/package.json`). |
| Build | `cd plugin && node build.mjs && git status -s` | `0` | **PASS** | `Built dist/server.cjs and dist/app.html`; `git status -s` remained clean (zero diff). |
| Snapshot script | `python3 scripts/snapshot_context.py` | `0` | **PASS** | Returned valid JSON with `cwd`, `git_branch: "main"`, `modified_files: []`, and `top_level_entries`. |
| Live Antigravity runtime QA | — | — | **NOT RUN** | Deferred to Phase 5; Phase 0 is static reconnaissance and specification only. |

---

## Limitations

- No typechecking or automated unit/integration tests exist in the repository at baseline.
- Antigravity host behavior (`app.sendMessage()`, `getHostCapabilities()`, `onhostcontextchanged`, `${PLUGIN_DATA}` resolution) is known from source inspection only and has not been runtime-verified in this phase.
