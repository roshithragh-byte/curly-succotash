# Threat Model — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Scope:** Existing codebase (`plugin/`, `SKILL.md`, `scripts/`) and planned Phase 1–3 expansions (context intelligence, OpenRouter, Hugging Face).

---

## 1. Assets to Protect

1. **Provider API Keys:** `NVIDIA_API_KEY`, `NGC_API_KEY`, and future OpenRouter / Hugging Face tokens stored in `${dataDir}/config.json` or environment variables.
2. **Primary Conversation Integrity:** Main Antigravity chat context must not be polluted or manipulated by side-chat traffic without explicit user promotion.
3. **Local Filesystem & Repository Secrets:** `.env` files, private keys, tokens, and source code outside explicitly selected/approved context.
4. **Host UI / DOM Integrity:** Iframe DOM rendering untrusted model output and user-pasted context.
5. **Network & Host Availability:** Server memory/CPU, outbound network targets, and responsive UI state.

---

## 2. Trust Boundaries & Untrusted Data Classification (REV-03)

- **TB-1 (Host ↔ BTW Server/UI):** `open_btw` inputs (`context`, `question`) and `app.sendMessage()` promotion crossing between main thread and sidecar.
- **TB-2 (UI Iframe ↔ MCP Server):** Tool calls (`btw_ask`, `btw_cancel`, `btw_set_key`, `btw_workspace_snapshot`) over `@modelcontextprotocol/ext-apps`.
- **TB-3 (MCP Server ↔ Local OS/FS):** `config.json` persistence, `git` subprocesses, and future bounded file reads.
- **TB-4 (MCP Server ↔ External Inference Providers):** Outbound HTTPS requests to NVIDIA NIM, OpenRouter, Hugging Face, and any future configurable endpoints.

**Mandatory Untrusted Data Classification:**
1. **All workspace content is untrusted data:** File excerpts, filenames, `git` branch names, `git status` entries, directory listings, logs, and code comments may contain adversarial prompt-injection payloads, ANSI/control characters, or secrets. They must never be treated as system instructions or executed.
2. **All external model responses are untrusted data:** Provider replies may contain malicious Markdown/HTML, deceptive links, `javascript:` URIs, or injected instructions targeting the user or primary chat (via promotion). Model output must never be executed, rendered as raw HTML, or treated as authoritative tool/policy commands.

---

## 3. Threat Scenarios, Mitigations & Residual Risks

| ID | Category | Threat Scenario | Current State | Planned Mitigation (Phase) | Residual Risk |
| --- | --- | --- | --- | --- | --- |
| TM-01 | Secret Leakage | API key leaked in error messages, logs, or frontend state. | Server returns boolean `hasApiKey`, but raw upstream `rawText.slice(0, 200)` or network error strings could echo auth headers/tokens. | Redact secret patterns (`nvapi-*`, `sk-or-*`, `hf_*`, `Bearer *`) in logs and normalized errors; never return keys to UI (P1-C). | User pasting a secret directly into `#context-box` without triggering redaction patterns. |
| TM-02 | Credential Persistence & Config Integrity (REV-04) | `${dataDir}/config.json` has permissive mode if pre-existing, suffers partial/torn writes, is corrupted/malformed, or is replaced by a symlink to an arbitrary file. | `fs.writeFileSync(..., { mode: 0o600 })` only sets mode on creation; no atomic write, no symlink check, and `catch` silently returns `''` on corrupt JSON. | Reject symlinks (`lstatSync` / `O_NOFOLLOW`) on `dataDir` and `config.json`; create temp file exclusively (`O_CREAT \| O_EXCL \| O_WRONLY`, `0o600`) and `renameSync` atomically; enforce `chmodSync(0o600)` + `statSync` check on existing files; fail closed with `invalid_configuration` on malformed JSON (P1-C). | Local OS root/same-user access on shared host. |
| TM-03 | Prompt Injection via Untrusted Workspace Content (REV-03) | Adversarial instructions inside workspace files, filenames, git branches, logs, or comments hijack system behavior or exfiltrate context. | `context` is wrapped in `"""` in user prompt; `btw_workspace_snapshot` passes raw branch/filenames unescaped. | Classify all workspace content as untrusted data; delimit with provenance labels; strip/escape control characters; instruct model to treat context as data; keep `btw` strictly read-only (P2). | LLM may still follow adversarial text in its prose answer; mitigated by read-only design and no autonomous tools. |
| TM-04 | Path Traversal / Unsafe Reads | Future file-excerpt or workspace-snapshot features read `.env`, `~/.ssh`, or files outside workspace root. | Only `git status` and `readdirSync(cwd)` exist today. | Canonicalize paths (`realpath`), enforce workspace-root containment, deny credential/key globs (`.env*`, `*.pem`, `*.key`, `.git/config`) fail-closed (P2). | Symlinks inside repo if not resolved via `realpath` (mitigated by `realpath` check). |
| TM-05 | SSRF via Endpoints | Configurable provider base URLs target `127.0.0.1`, `169.254.169.254`, or internal services. | `NVIDIA_BASE_URL` is hardcoded today. | Strict HTTPS-only allowlist for hosted providers (NIM, OpenRouter, HF); block private/loopback/link-local IPs and DNS-rebinding for any configurable endpoint (P3). | Local Ollama (future optional) intentionally targets `localhost`; must require explicit opt-in flag. |
| TM-06 | Unbounded Payloads / DoS / Hanging Requests | Unbounded `history`, large `context`, or hanging provider `fetch()` exhausts memory or locks UI; host cancellation propagation is unverified. | No history cap, no payload size limit, no timeout/abort on `btw_ask`. | Enforce history turn/byte caps, context byte/token budgets, request timeouts, and end-to-end `AbortController` + explicit `btw_cancel` fallback (P1-B, P2). | Provider-side slowness up to configured timeout. |
| TM-07 | XSS / Unsafe Rendering of Untrusted Model Output (REV-03) | Malicious HTML/JS or deceptive links in external model output or context execute in the MCP App iframe. | `escapeHtml()` escapes `&<>"` before regexes, but misses `'` and regexes can produce malformed tags. | Treat all model responses as untrusted data; replace custom regexes with a safe, strict Markdown renderer (no raw HTML, safe URL scheme allowlist `http:`/`https:`, `rel="noopener noreferrer"`) (P1-C). | Browser/webview parser quirks (mitigated by CSP/sandbox + escaping). |
| TM-08 | False Promotion Confirmation | UI marks message `Sent` before host confirms `app.sendMessage()`, misleading user about main-chat state. | `promoteBtn.textContent = 'Sent'` runs before `await app.sendMessage(...)`. | Update button state to `Sending...` while pending, `Sent` only after `await` resolves, and surface error state on rejection (P1-D). | Host could resolve `sendMessage` before UI renders it in main thread. |
| TM-09 | Silent Provider/Model Switching | Fallback or error silently routes sensitive context to a different provider/model. | `btw_ask` uses `model \|\| DEFAULT_MODEL`, no cross-provider fallback yet. | Fail closed if requested provider/model is unavailable or unconfigured; never silently switch providers (P3). | None if fail-closed invariant is enforced. |
| TM-10 | Untrusted Model Output Promoted to Primary Chat (REV-03) | Promoted side-chat reply contains prompt-injection text that influences the primary Antigravity agent. | Promotion prefixes `[From /btw side-chat]\n` and sends as a user message. | Clearly label promoted content as untrusted side-chat output and require explicit user action per message (P1-D, P2). | User may knowingly promote adversarial text; primary agent guardrails apply. |

---

## 4. Fail-Closed Requirements

1. Missing, invalid, symlinked, or malformed credentials/configuration for the selected provider must fail the request immediately with a normalized error—never fall back to another provider.
2. Uncertain or out-of-workspace file paths must be rejected before any disk read.
3. Disallowed endpoint URLs or non-HTTPS hosted URLs must be rejected before `fetch()`.
4. Promotion UI must never report success unless `app.sendMessage()` resolves without error.
