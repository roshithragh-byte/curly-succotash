# AXIOM — Commit-Pinned Local Verification Report

**Date:** 2026-12-29
**Branch:** `publication/axiom-v1`
**Baseline:** `ff7f7cb8264f4d3bac1df2d70e3def922bef1e80` (`docs/phase-0-baseline-review`)
**Commit 1 (product, 43 files):** `e3049186536f8f84919fd036194bcf0843b05cb0` — `feat: publish Axiom plugin implementation`
**Commit 2 (docs, 6 files):** `e4e6fbb39e45ebc9202aa6ef432faa13b2ce839d` — `docs: add Axiom phase evidence and evaluation reports`
**Executive Verdict:** **PASS WITH NON-BLOCKING FINDINGS**

---

## 1. Environment (`environment.txt`)

- Node: `v26.15.1`
- npm: `11.21.3`
- TypeScript: `7.0.2`
- Git: `2.53.0`
- OS / Arch: `Ubuntu 26.04.1 LTS` (`Linux 7.0.0-56-generic x86_64`)

## 2. Automated Verification

| Check | Command | Exit | Result | Artifact |
|---|---|---:|---|---|
| Full test suite | `cd plugin && npm test` | `0` | **57/57 pass**, 0 fail, 0 cancelled, 0 skipped, 0 todo (`6365.42ms`) | `test-results.log` |
| TypeScript typecheck | `cd plugin && npm run typecheck` | `0` | **PASS** (0 errors) | `typecheck.log` |
| Build 1 | `cd plugin && npm run build` | `0` | **PASS** | `build-1.log` |
| Build 2 | `cd plugin && npm run build` | `0` | **PASS** | `build-2.log` |
| Working-tree diff check | `git diff --check` | `0` | **PASS** | `git-integrity.txt` |
| Commit 1 whitespace check | `git diff-tree --check ff7f7cb8… e3049186…` | `0` | **PASS** (0 issues) | `git-integrity.txt` |
| Commit 2 whitespace check | `git diff-tree --check e3049186… e4e6fbb3…` | `2` | Historical Markdown trailing double-space hard line breaks & 2 EOF blank lines only | `git-integrity.txt` |

## 3. Reproducible Build Comparison (`artifact-sha256.txt`, `source-sha256.txt`)

- Source manifest: `61` files hashed; identical after Build 1 and Build 2; zero tracked files changed.
- `plugin/dist/server.cjs` (`1425403` bytes):
  - pre-build: `c342565909d5d241242f21f8acf556e800d92ffde4c1b6808b09ab9e94a53ecd`
  - build 1: `c342565909d5d241242f21f8acf556e800d92ffde4c1b6808b09ab9e94a53ecd`
  - build 2: `c342565909d5d241242f21f8acf556e800d92ffde4c1b6808b09ab9e94a53ecd`
  - Byte-for-byte match (`pre == b1 == b2`): **true**
- `plugin/dist/app.html` (`787127` bytes):
  - pre-build: `7c0e9571b11a30b609a72b28d9e36bb28c4323b7af5d1512eb0c1d62ebda15bf`
  - build 1: `7c0e9571b11a30b609a72b28d9e36bb28c4323b7af5d1512eb0c1d62ebda15bf`
  - build 2: `7c0e9571b11a30b609a72b28d9e36bb28c4323b7af5d1512eb0c1d62ebda15bf`
  - Byte-for-byte match (`pre == b1 == b2`): **true**

## 4. Security & Privacy Scan (`security-scan-summary.txt`)

- Scanned all `49` committed files (including compiled `dist/`).
- Real credentials detected: **0**
- High/Critical security findings: **0**
- Local home paths / usernames / emails / conversation IDs detected: **0** (48 files; `package-lock.json` excluded from URL/email noise).
- Informational only: synthetic test fixtures in 6 `plugin/test/` files + documented synthetic QA marker in `PHASE_5_P0_P1_REMEDIATION_REPORT.md` (values not emitted).

## 5. Outstanding Limitations

- Live Antigravity `aux_pane` visual QA of the latest build: **UNVERIFIED** (pending App reload).
- OpenRouter live inference: **UNVERIFIED**.
- Hugging Face live inference: **EXTERNALLY BLOCKED** (account/credit requirements).
- Phase 0 Tests C (same-session workspace switch), E (multi-root workspace), F (restart persistence): **UNVERIFIED**.
- **Project Intelligence (`PRJ` Phase 1):** **NOT IMPLEMENTED** in this snapshot.
- Nine deferred INFORMATIONAL review items remain open as documented.
