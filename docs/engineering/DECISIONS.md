# Engineering Decisions — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Governance:** Only decisions explicitly confirmed in `BTW — Living Product & System Prompt` or `BTW — Antigravity Phased Implementation Prompt` are marked **Accepted**. All other items remain **Proposed** or **Unresolved** pending user approval.

---

## Accepted Decisions

| ID | Decision | Rationale | Source | Date |
| --- | --- | --- | --- | --- |
| DEC-01 | Operate exclusively in Google Antigravity for this phased implementation. | Execution contract requirement. | Phased Implementation Prompt §0 | 2026-12-05 |
| DEC-02 | Keep BTW as a read-only, conversation-isolated sidecar; never turn it into an autonomous coding agent. | Core product invariant. | Living Product Prompt §1–2 | 2026-12-05 |
| DEC-03 | Implement OpenRouter and Hugging Face at equal priority in the provider-expansion phase (Phase 3), retaining NVIDIA NIM. | Explicitly approved by user; neither deferred in favor of the other. | Living Product Prompt §4, §9, §12 | 2026-12-05 |
| DEC-04 | Preserve `ui://btw/app.html` resource URI and `open_btw` / `com.google.antigravity/ui` entrypoints unless runtime testing proves a change is required. | Avoid breaking existing Antigravity host integration. | Living Product Prompt §8 | 2026-12-05 |
| DEC-05 | Keep full-repository indexing out of scope. | Preserves lightweight scope and explicit context boundaries. | Living Product Prompt §7 | 2026-12-05 |

---

## Proposed Decisions (Pending User Approval)

| ID | Proposal | Rationale | Target Phase | Date |
| --- | --- | --- | --- | --- |
| PROP-01 | Use Node.js built-in `node:test` + `node:assert/strict` (with `esbuild` or `tsx`/Node TS strip-types) instead of adding Jest/Vitest. | Node `v26.13.0` is installed; minimizes dependency footprint and keeps builds fast. | Phase 1 | 2026-12-05 |
| PROP-02 | Add `typescript` as a devDependency with `tsconfig.json` (`strict: true`, `noEmit: true`) for `npm run typecheck`. | `tsc` is currently missing; `esbuild` strips types without typechecking. | Phase 1 | 2026-12-05 |
| PROP-03 | Keep `docs/engineering/` as the canonical repository location for Phase 0–6 engineering/QA artifacts. | Separates documentation and QA evidence from `plugin/src/` and `plugin/dist/`. | Phase 0 | 2026-12-05 |
| PROP-04 | Set initial Phase 1 bounds to: 20 conversation turns max, 32 KB history payload max, 60s chat request timeout, 5–10s model discovery timeout. | Prevents unbounded memory/payload growth and hanging requests. | Phase 1 | 2026-12-05 |

---

## Unresolved Questions

| ID | Question | Impact | Status |
| --- | --- | --- | --- |
| UNR-01 | What provider or product does **"Kegel"** refer to? | Excluded from roadmap until clarified. | Open |
| UNR-02 | Should manual session export be included in Phase 4 while keeping sessions ephemeral by default? | Phase 4 scope. | Open |
| UNR-03 | Is side-by-side model comparison worth its added latency and inference cost? | Deferred past Phase 4 unless approved. | Open |
| UNR-04 | Should `Ollama` and generic OpenAI-compatible endpoints be scheduled immediately after Phase 3 or kept deferred? | Post-Phase 3 roadmap. | Open |
