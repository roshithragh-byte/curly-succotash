# btw — Ephemeral Side-Chat Skill & Antigravity MCP App

A lightweight `/btw` side-channel package for asking quick questions, syntax lookups, and workspace checks **without polluting your main conversation history or context window**.

Includes:
1. **Open Agent Skill (`SKILL.md`)** — Read-only, hyper-concise `/btw` protocol for Antigravity, Gemini CLI, and compatible agent harnesses.
2. **Antigravity MCP App Plugin (`plugin/`)** — An isolated side-pane / sidebar chat UI (`ui://btw/app.html`) backed by **NVIDIA NIM free-endpoint models** (`integrate.api.nvidia.com/v1`), so side-questions never enter the main chat thread.

---

## Structure

```text
btw/
├── SKILL.md                      # Core Agent Skill definition
├── references/
│   └── output-formats.md         # Compact response templates
├── scripts/
│   └── snapshot_context.py       # Read-only git/workspace JSON snapshot helper
└── plugin/                       # Antigravity MCP App plugin
    ├── plugin.json               # Plugin manifest
    ├── mcp_config.json           # MCP server launcher
    ├── build.mjs                 # Bundles server.cjs & single-file app.html
    └── src/
        ├── server.ts             # MCP server + NVIDIA NIM integration
        └── app.ts                # Isolated side-chat UI (@modelcontextprotocol/ext-apps)
```

---

## Setup: Agent Skill

Copy or symlink the root folder into your skills directory:

```bash
ln -sfn "$(pwd)" ~/.gemini/antigravity/skills/btw
```

Trigger with `/btw <your question>` in Antigravity or Gemini CLI.

---

## Setup: Antigravity MCP App Plugin (Isolated Side-Chat)

### 1. Install & Build

```bash
cd plugin
npm install
node build.mjs
```

### 2. Register in Antigravity

Symlink `plugin/` into `~/.gemini/config/plugins/btw`:

```bash
ln -sfn "$(pwd)" ~/.gemini/config/plugins/btw
```

Restart `btw_btw` in **MCP Servers** settings (or reload the Antigravity window).

### 3. Add Your NVIDIA API Key

Get a free API key from [build.nvidia.com](https://build.nvidia.com), then either:
- Export `NVIDIA_API_KEY` (or `NGC_API_KEY`) in your environment, **or**
- Open **BTW Side-Chat** from the right-side pane's **`+`** menu (or left sidebar), click **Key**, and paste your `nvapi-...` key (saved locally with `0600` permissions in `${PLUGIN_DATA}/config.json`).

---

## Features

- **Completely Isolated:** Uses app-only MCP tools (`visibility: ["app"]`) so the main conversation model never sees your `/btw` questions or replies.
- **Live NVIDIA Model Selector:** Fetches available models from `https://integrate.api.nvidia.com/v1/models` with a refresh button and an **All** toggle.
- **Optional Context & Snapshot:** Paste a snippet from the main chat or attach a read-only workspace snapshot (`cwd`, `git_branch`, `modified_files`).
- **Promote When Needed:** Optionally send a specific side-chat reply back to the main chat with **Send to main chat**.
- **Minimize & Close:** Collapse the panel to its header bar or clear/close the ephemeral session.
