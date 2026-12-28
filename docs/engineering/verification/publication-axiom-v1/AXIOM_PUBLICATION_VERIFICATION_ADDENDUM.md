# Axiom — Publication & Commit-Pinned Verification Addendum

**Date:** 2026-12-29
**Status:** Local-Only Draft (not yet committed to `evidence/axiom-project-intelligence`)
**Target Evidence Branch:** `evidence/axiom-project-intelligence` (append-only; historical commit `958a45968299b4e10a6b6c8f2a7596e10a4ac95c` remains unchanged)
**Publication Branch:** `publication/axiom-v1` (branched from `docs/phase-0-baseline-review` @ `ff7f7cb8264f4d3bac1df2d70e3def922bef1e80`)

---

## A. Purpose and Provenance

This document is an **append-only follow-up addendum** to `docs/engineering/AXIOM_PROJECT_INTELLIGENCE_EVIDENCE.md` on `evidence/axiom-project-intelligence` (`958a45968299b4e10a6b6c8f2a7596e10a4ac95c`, parent `11bd0029f4795b7ef6590e289f2580e0109da1e4`).

- **Historical evidence (`958a4596…`)** remains **unmodified**. It documented the earlier uncommitted working tree (Snapshot B) prior to publication.
- **This addendum** records the subsequent pre-publication corrections (`PRR-001`), the two local publication commits on `publication/axiom-v1`, and fresh commit-pinned verification executed against those exact commits.
- **Corrections relative to historical `AXIOM_PROJECT_INTELLIGENCE_EVIDENCE.md` (recorded here without rewriting `958a4596…`):**
  1. The 6 historical reports committed on `958a4596…` had trailing whitespace/blank lines normalized (`diff -uBbw` empty; content-equivalent, not byte-for-byte identical SHA-256).
  2. Host file `~/.gemini/antigravity/mcp/btw_btw/open_btw.json` contained the updated provider-neutral description (`2026-12-28 21:48:44`) rather than pre-rename text; it lacked `displayName`/`title` and predated the `22:00:34` C1–C8 build.
  3. Untrusted-context wrapper reference `server.ts:189` → `buildChatMessages()` in `plugin/src/server.ts` (line `193`); side-channel prompt `server.ts:54` → `SYSTEM_INSTRUCTION` in `plugin/src/server.ts` (line `58`).
  4. C4 (`core.fsmonitor=false`, `core.hooksPath=/dev/null`, `--no-optional-locks`, `GIT_OPTIONAL_LOCKS=0`) now has a dedicated observable regression test (`plugin/test/integration/mcp-server.test.ts`), bringing the suite from `56` to **`57`** tests.
  5. Untracked `diff_output.txt` referenced in earlier reports is no longer present in the working tree.
  6. Approved architecture material `PRJ-01`–`PRJ-12`, `ADR-01`–`ADR-12`, and `AXIOM-PRJ-ARCH-002` is maintained externally in **Notion** (not mirrored in this repository).
  7. Authoritative SHA-256 of `docs/engineering/PHASE_5_EVALUATION_REPORT.md` on `publication/axiom-v1` (Commit 2 blob OID `128206fe2a98f2440e8076e7adb69a7946ba02bf`, working tree, and `source-sha256.txt`) is **`9d0f516a25f85514fd3dc4ca089ff0521db5892d44203c27c32ca8c8ecc9cff7`** (`64` hex characters). *(An earlier draft note mis-transcribed a 63-character string missing one `5` at position 13–14; the earlier pre-`PRR-001` whitespace-normalized blob on `958a4596…` is `d26cd3906651d11d2a6a57ec7d5fafd4368c34be2a71c114f3604f7cbc22b138`.)*

---

## B. Publication Commits (`publication/axiom-v1`)

| Order | Full SHA | Parent SHA | Message | Files |
|---:|---|---|---|---:|
| Baseline | `ff7f7cb8264f4d3bac1df2d70e3def922bef1e80` | — | `docs: revise Phase 0 baseline artifacts for review findings REV-01..REV-07` | — |
| **Commit 1** | `e3049186536f8f84919fd036194bcf0843b05cb0` | `ff7f7cb8264f4d3bac1df2d70e3def922bef1e80` | `feat: publish Axiom plugin implementation` | **`43`** |
| **Commit 2** | `e4e6fbb39e45ebc9202aa6ef432faa13b2ce839d` | `e3049186536f8f84919fd036194bcf0843b05cb0` | `docs: add Axiom phase evidence and evaluation reports` | **`6`** |

### Complete 49-File Publication Inventory

**Commit 1 — Product Manifest (`43` files):**
- Config / metadata (`8`): `README.md`, `plugin/build.mjs`, `plugin/package.json`, `plugin/package-lock.json`, `plugin/plugin.json`, `plugin/tsconfig.json`, `plugin/src/package.json`, `plugin/test/package.json`
- Assets (`1`): `plugin/assets/logo.svg`
- Compiled distribution (`2`): `plugin/dist/app.html`, `plugin/dist/server.cjs`
- Product source (`21`): `plugin/src/app.ts`, `plugin/src/server.ts`, `plugin/src/config/credentials.ts`, `plugin/src/config/limits.ts`, `plugin/src/config/policy.ts`, `plugin/src/config/redaction.ts`, `plugin/src/context/budget.ts`, `plugin/src/context/path-safety.ts`, `plugin/src/context/snapshot.ts`, `plugin/src/context/types.ts`, `plugin/src/providers/http.ts`, `plugin/src/providers/huggingface.ts`, `plugin/src/providers/nvidia-models.ts`, `plugin/src/providers/nvidia.ts`, `plugin/src/providers/openrouter.ts`, `plugin/src/providers/registry.ts`, `plugin/src/providers/types.ts`, `plugin/src/ui/icons.ts`, `plugin/src/ui/markdown.ts`, `plugin/src/ui/state.ts`, `plugin/src/ui/styles.css`
- Automated tests (`11`): `plugin/test/integration/mcp-server.test.ts`, `plugin/test/integration/reliability.test.ts`, `plugin/test/providers/providers.test.ts`, `plugin/test/ui/browser-layout.test.ts`, `plugin/test/ui/state.test.ts`, `plugin/test/unit/context.test.ts`, `plugin/test/unit/credentials.test.ts`, `plugin/test/unit/markdown.test.ts`, `plugin/test/unit/models.test.ts`, `plugin/test/unit/redaction.test.ts`, `plugin/test/unit/trust-boundary.test.ts`

**Commit 2 — Engineering Documentation Manifest (`6` files):**
- `docs/engineering/PHASE_1_INTEGRATION_REVIEW.md`
- `docs/engineering/PHASE_2_EVIDENCE.md`
- `docs/engineering/PHASE_3_EVIDENCE.md`
- `docs/engineering/PHASE_4_EVIDENCE.md`
- `docs/engineering/PHASE_5_EVALUATION_REPORT.md`
- `docs/engineering/PHASE_5_P0_P1_REMEDIATION_REPORT.md`

*Preserved compatibility identifiers:* `"name": "btw"` (`plugin/plugin.json`), `mcpServers.btw` (`plugin/mcp_config.json`), `ui://btw/app.html`, `open_btw`, and `btw_*` tool IDs.

---

## C. Commit-Pinned Verification Summary

Executed against `publication/axiom-v1` @ `e4e6fbb39e45ebc9202aa6ef432faa13b2ce839d` (Commit 1 `e3049186536f8f84919fd036194bcf0843b05cb0`):

- **Environment (`environment.txt`):** Node `v26.15.1`, npm `11.21.3`, TypeScript `7.0.2`, Git `2.53.0`, `Ubuntu 26.04.1 LTS` (`Linux 7.0.0-56-generic x86_64`).
- **Automated tests (`test-results.log`):** `cd plugin && npm test` — exit `0`, **`57/57` pass**, `0` fail, `0` cancelled, `0` skipped, `0` todo (`6365.42ms`).
- **TypeScript typecheck (`typecheck.log`):** `cd plugin && npm run typecheck` (`tsc --noEmit`) — exit `0`, `0` errors.
- **Reproducible builds (`build-1.log`, `build-2.log`, `artifact-sha256.txt`, `source-sha256.txt`):**
  - Two consecutive `cd plugin && npm run build` runs exited `0`.
  - Source manifest (`61` files) remained identical after Build 1 and Build 2; **zero tracked files changed**.
  - `plugin/dist/server.cjs` (`1425403` bytes): `c342565909d5d241242f21f8acf556e800d92ffde4c1b6808b09ab9e94a53ecd` (`pre_build == build_1 == build_2`).
  - `plugin/dist/app.html` (`787127` bytes): `7c0e9571b11a30b609a72b28d9e36bb28c4323b7af5d1512eb0c1d62ebda15bf` (`pre_build == build_1 == build_2`).
- **Whitespace / commit integrity (`git-integrity.txt`):**
  - `git diff --check`: exit `0`.
  - Commit 1 (`ff7f7cb8… .. e3049186…`): exit `0` (`0` issues).
  - Commit 2 (`e3049186… .. e4e6fbb3…`): exit `2` (**non-blocking** — pre-existing Markdown trailing double-space hard line breaks in header metadata lines and 2 EOF blank lines in `PHASE_5_EVALUATION_REPORT.md` and `PHASE_5_P0_P1_REMEDIATION_REPORT.md`).
- **Security & privacy scan (`security-scan-summary.txt`):**
  - Scanned all `49` committed files including compiled `dist/`.
  - Real credentials: **`0`**. High/Critical security findings: **`0`**. Local paths / usernames / emails / conversation IDs: **`0`** (`package-lock.json` excluded from URL/email noise).
  - Synthetic fixtures only (values redacted): 6 `plugin/test/` files + 1 documented synthetic QA marker in `PHASE_5_P0_P1_REMEDIATION_REPORT.md`.

---

## D. Outstanding Limitations

*Automated verification does **not** prove live host integrations, external provider inference, or Phase 1 Project Intelligence implementation.*

- **Live Antigravity `aux_pane` visual QA:** **UNVERIFIED** (pending App reload for latest build & Axiom `displayName`).
- **OpenRouter live inference:** **UNVERIFIED**.
- **Hugging Face live inference:** **EXTERNALLY BLOCKED** (account/credit requirements).
- **Phase 0 Tests C / E / F** (same-session workspace switch, multi-root workspace, restart persistence): **UNVERIFIED**.
- **Project Intelligence (`PRJ` Phase 1):** **NOT IMPLEMENTED** in this snapshot.
- **Nine deferred INFORMATIONAL findings:** **OPEN** (unchanged from Pre-Landing Review).

---

## E. Supporting Verification Artifacts (Exact Copies)

Copied byte-for-byte from `artifacts/local-verification/` into this draft package (see `manifest.sha256` and `draft-integrity-report.md`):

- `verification-report.md`
- `environment.txt`
- `test-results.log`
- `typecheck.log`
- `build-1.log`
- `build-2.log`
- `source-sha256.txt`
- `artifact-sha256.txt`
- `git-integrity.txt`
- `security-scan-summary.txt`
