# Current Architecture — BTW Engineering Sidecar

**Date:** 2026-12-05  
**Source of Truth:** Inspected directly from `plugin/src/server.ts`, `plugin/src/app.ts`, `plugin/build.mjs`, `plugin/mcp_config.json`, `plugin/plugin.json`, `SKILL.md`, and `scripts/snapshot_context.py`.

---

## 1. Component Responsibilities

| Component | File(s) | Responsibility |
| --- | --- | --- |
| Agent Skill | `SKILL.md`, `references/output-formats.md`, `scripts/snapshot_context.py` | Read-only `/btw` side-channel protocol for primary agent harnesses when invoked via `/btw`. |
| Plugin Manifest & Launcher | `plugin/plugin.json`, `plugin/mcp_config.json` | Registers the `btw` stdio MCP server (`dist/server.cjs`) with `--data_dir=${PLUGIN_DATA}`. |
| Build Script | `plugin/build.mjs` | Bundles `server.ts` (`dist/server.cjs`) and `app.ts` into a single-file `dist/app.html` with inline CSS/JS. |
| MCP Server | `plugin/src/server.ts` | Serves `ui://btw/app.html`, exposes `open_btw` to the host/model, exposes app-only tools (`btw_list_models`, `btw_ask`, `btw_set_key`, `btw_workspace_snapshot`), manages `${dataDir}/config.json`, and calls NVIDIA NIM HTTP endpoints. |
| MCP App Frontend | `plugin/src/app.ts` | Connects via `@modelcontextprotocol/ext-apps` (`App`), manages in-memory `history`, renders messages, handles key/context/snapshot panels, and promotes selected replies via `app.sendMessage()`. |

---

## 2. End-to-End Request & Data Flow

```mermaid
flowchart LR
    Host["Antigravity Host / Primary Chat"] -->|"open_btw(context, question)"| Server["MCP Server (server.ts)"]
    Server -->|"resource ui://btw/app.html"| UI["MCP App Iframe (app.ts)"]
    Host <-->|"host context + capabilities"| UI

    UI -->|"btw_list_models (app-only)"| Server
    Server -->|"GET /v1/models (5s timeout)"| NIM["NVIDIA NIM API"]

    UI -->|"btw_workspace_snapshot (app-only)"| Server
    Server -->|"git rev-parse, git status, readdir(cwd)"| LocalFS["Local Workspace (read-only)"]

    UI -->|"btw_set_key (app-only)"| Server
    Server -->|"write mode 0600"| Config["${dataDir}/config.json"]

    UI -->|"btw_ask(question, context, model, history)"| Server
    Server -->|"POST /v1/chat/completions (no timeout)"| NIM
    NIM -->|"answer JSON"| Server
    Server -->|"structuredContent.answer"| UI

    UI -->|"Send to main chat: app.sendMessage()"| Host
```

---

## 3. Key Flows & Lifecycles

### Provider Flow (NVIDIA NIM only)
- **Model discovery:** `btw_list_models` queries `https://integrate.api.nvidia.com/v1/models` with `AbortSignal.timeout(5000)`. Models are sorted and filtered by `isChatModel()` (substring exclusion of `embed`, `retriever`, `nvclip`, `safety`, `topic-control`, `pii`, `detector`, `translate`, `calibration`). On failure, `FALLBACK_CHAT_MODELS` (16 models) is returned.
- **Inference:** `btw_ask` reads `NVIDIA_API_KEY` / `NGC_API_KEY` or `${dataDir}/config.json` and posts `{ model, messages, temperature: 0.3, max_tokens: 2048 }` to `https://integrate.api.nvidia.com/v1/chat/completions`. No timeout or cancellation signal is attached.

### Context Flow
- **Initial pre-fill:** `open_btw` accepts optional `context` and `question` arguments; `app.ts` populates `#context-box` and `#prompt-input` (and auto-sends `sc.question` if `history.length === 0`).
- **Manual context:** User toggles `#context-wrap` and pastes text into `#context-box`.
- **Workspace snapshot:** Clicking `Snapshot` calls `btw_workspace_snapshot`, which runs `git rev-parse --abbrev-ref HEAD`, `git status --short` (up to 15 lines), and `fs.readdirSync(cwd)` (up to 25 entries), appending the JSON to `#context-box`.

### Session Lifecycle
- Ephemeral in-memory `history: Turn[]` in `app.ts`.
- `Clear` empties `history` and re-renders.
- `Close` empties `history`, hides `#shell`, shows `#closed-screen`, and attempts `window.close()`.
- Reloading the panel resets all state.

### Trust Boundaries
1. **Primary Chat ↔ Side-Chat:** Enforced by MCP App `visibility: ['app']` on `btw_list_models`, `btw_ask`, `btw_set_key`, `btw_workspace_snapshot`. Only `open_btw` is model-visible; promotion requires explicit user click on `Send to main chat`.
2. **Frontend Iframe ↔ MCP Server:** Credentials stay server-side (`hasApiKey` boolean only sent to UI; `btw_set_key` sends key one-way to server).
3. **MCP Server ↔ External Provider (NVIDIA NIM):** Outbound HTTPS carries `SYSTEM_INSTRUCTION`, `history`, `context`, and `question`.
4. **Local Workspace ↔ Context:** `btw_workspace_snapshot` reads `cwd` metadata only; no arbitrary file-read tool exists yet.
