# Axiom (internal slug: `btw`) — Ephemeral Side-Chat Skill & Antigravity MCP App

A lightweight `/btw` side-channel package for asking quick questions, syntax lookups, and workspace checks **without polluting your main conversation history or context window**.

Includes:
1. **Open Agent Skill (`SKILL.md`)** — Read-only, hyper-concise `/btw` protocol for Antigravity, Gemini CLI, and compatible agent harnesses.
2. **Antigravity MCP App Plugin (`plugin/`, display name: Axiom)** — An isolated right-side auxiliary pane UI (`aux_pane`, `ui://btw/app.html`) backed by configured inference providers (**NVIDIA NIM**, **OpenRouter**, **Hugging Face**), so side-questions never enter the main chat thread.

*(All internal compatibility identifiers remain `btw`, `btw_btw`, `ui://btw/app.html`, `open_btw`, and `btw_*`. Phase 1 Project Intelligence is not implemented in this snapshot.)*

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
        ├── server.ts             # MCP server + multi-provider integration
        ├── app.ts                # Isolated side-chat UI (@modelcontextprotocol/ext-apps)
        ├── config/               # Credentials, limits, SSRF policy, redaction
        ├── context/              # Typed context, path safety, budgeting, snapshot
        ├── providers/            # NVIDIA NIM, OpenRouter, Hugging Face adapters
        └── ui/                   # State controller, safe Markdown, icons, styles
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

### 3. Add Your Provider API Key

Configure an API key for your chosen provider (`NVIDIA_API_KEY` / `NGC_API_KEY`, `OPENROUTER_API_KEY`, or `HF_TOKEN`), either by:
- Exporting the provider's environment variable, **or**
- Opening **Axiom** from the right-side pane's **`+`** menu, opening **Settings**, and pasting your API key (saved locally with `0600` permissions in `${PLUGIN_DATA}/config.json`).

*Note: NVIDIA NIM live inference has been user-verified previously. OpenRouter live inference has not yet been verified, and Hugging Face live inference is currently blocked by external account/credit requirements. Live `aux_pane` visual QA of the latest build is pending Antigravity App reload.*

---

## Features

- **Completely Isolated:** Uses app-only MCP tools (`visibility: ["app"]`) so the main conversation model never sees your side-chat questions or replies.
- **Multi-Provider Model Selector:** Supports NVIDIA NIM, OpenRouter, and Hugging Face behind a strict HTTPS allowlist with a refresh button and an **All** toggle.
- **Optional Context & Snapshot:** Attach a manual snippet, read-only workspace snapshot (`cwd`, `git_branch`, `modified_files`), or bounded file excerpt with pre-send preview and best-effort secret redaction.
- **Promote When Needed:** Optionally send a specific side-chat reply back to the main chat with **Send to main chat** (`[From Axiom]`).
- **Minimize & Close:** Collapse the panel to its header bar or clear/close the ephemeral session.
