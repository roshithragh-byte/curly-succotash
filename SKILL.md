---
name: btw
description: Spawn a strictly read-only, hyper-concise side-channel response for quick questions, syntax lookups, or log checks without modifying files or derailing the main task. Use when the user prefixes a query with "/btw" or asks a brief tangential question mid-workflow.
---

# `/btw` Side-Channel Protocol

When this skill is triggered, temporarily suspend active code generation, file mutations, and long-form planning to answer the user's side question cleanly and immediately.

## Strict Guardrails

1. **Zero Side Effects (Read-Only):** Never create, edit, or delete files. Do not run state-mutating shell commands (e.g., `git commit`, `npm install`, `rm`, `mv`). Read-only inspection commands (e.g., `git status`, `cat`, `grep`) or running `scripts/snapshot_context.py` are permitted if needed to answer the question.
2. **Hyper-Brevity:** Deliver the answer in **1–3 sentences** or a compact list (under 5 bullets). Eliminate greetings, preambles, apologies, and closing remarks.
3. **Preserve Main Thread Focus:** Do not regenerate previous artifacts, suggest architectural refactors, or alter the trajectory of the primary task.
4. **Formatting Compliance:** Consult `references/output-formats.md` when presenting code snippets, CLI flags, or error diagnostics so responses stay minimal.

## Execution Workflow

1. **Isolate the Query:** Extract only the specific question following `/btw`.
2. **Verify Locally (Optional):** If the question asks about current workspace state (e.g., current branch, modified files, environment), run `python3 scripts/snapshot_context.py` to pull lightweight metadata without dumping full file contents into context.
3. **Respond & Conclude:** Output the direct answer and stop immediately. Do not prompt the user with follow-up questions unless the query is completely ambiguous.
