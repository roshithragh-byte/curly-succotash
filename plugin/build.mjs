import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

async function build() {
  fs.mkdirSync('dist', { recursive: true });

  // 1. Bundle MCP server to CommonJS for Node
  await esbuild.build({
    entryPoints: ['src/server.ts'],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    outfile: 'dist/server.cjs',
  });

  // 2. Bundle UI script for browser
  const uiResult = await esbuild.build({
    entryPoints: ['src/app.ts'],
    bundle: true,
    platform: 'browser',
    target: 'es2022',
    format: 'iife',
    minify: true,
    write: false,
  });

  const jsCode = uiResult.outputFiles[0].text;

  // 3. Emit single-file HTML
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>BTW Side-Chat</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    height: 100%;
    background: var(--color-background-primary, #111318);
    color: var(--color-text-primary, #e6e8ec);
    font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
    font-size: 13px;
    line-height: 1.45;
  }
  .shell {
    display: flex;
    flex-direction: column;
    height: 100vh;
    max-height: 100%;
  }
  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--color-border-primary, #2a2e38);
    background: var(--color-background-secondary, #181b22);
  }
  .header-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .title { font-weight: 600; font-size: 13px; white-space: nowrap; }
  .badge {
    font-size: 11px;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--color-background-tertiary, #232732);
    color: var(--color-text-secondary, #9aa2b1);
    border: 1px solid var(--color-border-secondary, #2e3340);
    white-space: nowrap;
  }
  .header-actions { display: flex; gap: 6px; flex-shrink: 0; }
  button {
    cursor: pointer;
    border: 1px solid var(--color-border-primary, #2e3340);
    background: var(--color-background-tertiary, #232732);
    color: var(--color-text-primary, #e6e8ec);
    border-radius: 6px;
    padding: 4px 8px;
    font-size: 12px;
    font-family: inherit;
  }
  button:hover:not(:disabled) { opacity: 0.9; }
  button:disabled { opacity: 0.5; cursor: not-allowed; }
  .btn-primary {
    background: var(--color-background-inverse, #3b82f6);
    color: var(--color-text-inverse, #ffffff);
    border-color: transparent;
    font-weight: 500;
  }
  .btn-ghost {
    background: transparent;
    border-color: var(--color-border-secondary, #2e3340);
    color: var(--color-text-secondary, #9aa2b1);
  }
  .btn-xs { padding: 2px 6px; font-size: 11px; }
  .btn-warn {
    border-color: var(--color-border-warning, #eab308);
    color: var(--color-text-warning, #facc15);
  }
  .panel {
    padding: 8px 12px;
    border-bottom: 1px solid var(--color-border-primary, #2a2e38);
    background: var(--color-background-secondary, #181b22);
  }
  .hidden { display: none !important; }
  .key-row { display: flex; gap: 6px; align-items: center; }
  input[type="password"], textarea, select {
    background: var(--color-background-primary, #111318);
    color: var(--color-text-primary, #e6e8ec);
    border: 1px solid var(--color-border-primary, #2e3340);
    border-radius: 6px;
    padding: 6px 8px;
    font-family: inherit;
    font-size: 12px;
  }
  input[type="password"] { flex: 1; }
  textarea { width: 100%; resize: vertical; }
  .messages {
    flex: 1;
    overflow-y: auto;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .empty-state {
    margin: auto;
    text-align: center;
    max-width: 280px;
    color: var(--color-text-secondary, #9aa2b1);
  }
  .empty-title { font-weight: 600; margin-bottom: 4px; color: var(--color-text-primary, #e6e8ec); }
  .empty-sub { font-size: 12px; }
  .msg {
    padding: 8px 10px;
    border-radius: 8px;
    max-width: 92%;
    word-break: break-word;
  }
  .msg-user {
    align-self: flex-end;
    background: var(--color-background-tertiary, #232732);
    border: 1px solid var(--color-border-secondary, #2e3340);
  }
  .msg-assistant {
    align-self: flex-start;
    background: var(--color-background-secondary, #181b22);
    border: 1px solid var(--color-border-primary, #2a2e38);
  }
  .msg-loading { opacity: 0.7; font-style: italic; }
  .msg-actions { margin-top: 6px; display: flex; justify-content: flex-end; }
  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    background: var(--color-background-primary, #0d0f14);
    padding: 1px 4px;
    border-radius: 4px;
  }
  pre {
    background: var(--color-background-primary, #0d0f14);
    padding: 8px;
    border-radius: 6px;
    overflow-x: auto;
    margin: 6px 0;
  }
  pre code { padding: 0; background: transparent; }
  .composer {
    padding: 8px 12px;
    border-top: 1px solid var(--color-border-primary, #2a2e38);
    background: var(--color-background-secondary, #181b22);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .model-controls {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }
  #model-select {
    max-width: 240px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .chk-label {
    display: flex;
    align-items: center;
    gap: 3px;
    font-size: 11px;
    color: var(--color-text-secondary, #9aa2b1);
    white-space: nowrap;
    cursor: pointer;
  }
  .closed-screen {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    height: 100vh;
    padding: 16px;
    text-align: center;
    color: var(--color-text-secondary, #9aa2b1);
  }
</style>
</head>
<body>
  <div id="closed-screen" class="closed-screen hidden">
    <div>BTW Side-Chat session cleared and closed.</div>
    <button id="reopen-btn" class="btn-primary">Reopen Side-Chat</button>
  </div>
  <div id="shell" class="shell">
    <div class="header">
      <div class="header-left">
        <span class="title">/btw</span>
        <span class="badge">Isolated</span>
      </div>
      <div class="header-actions">
        <button id="context-toggle" class="btn-ghost" title="Paste snippet from main chat">Context</button>
        <button id="snapshot-btn" class="btn-ghost" title="Attach read-only workspace snapshot">Snapshot</button>
        <button id="key-toggle" class="btn-ghost">Key</button>
        <button id="clear-btn" class="btn-ghost">Clear</button>
        <button id="min-btn" class="btn-ghost" title="Minimize">—</button>
        <button id="close-btn" class="btn-ghost" title="Close session">✕</button>
      </div>
    </div>

    <div id="key-panel" class="panel hidden">
      <div class="key-row">
        <input id="key-input" type="password" placeholder="Paste NVIDIA_API_KEY (nvapi-...) from build.nvidia.com" />
        <button id="key-save" class="btn-primary">Save</button>
      </div>
    </div>

    <div id="context-wrap" class="panel hidden">
      <textarea id="context-box" rows="3" placeholder="Optional: paste a snippet from the main chat answer here..."></textarea>
    </div>

    <div id="messages" class="messages"></div>

    <div id="composer" class="composer">
      <textarea id="prompt-input" rows="2" placeholder="Ask a quick side question (Enter to send, Shift+Enter for newline)..."></textarea>
      <div class="composer-bar" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <div class="model-controls">
          <select id="model-select">
            <option value="nvidia/nemotron-3.5-lightning-30b-a3b">Loading NVIDIA models...</option>
          </select>
          <button id="refresh-models" class="btn-ghost btn-xs" title="Refresh live NVIDIA models">↻</button>
          <label class="chk-label" title="Include embedding, safety, and utility models">
            <input id="show-all-models" type="checkbox" /> All
          </label>
        </div>
        <button id="send-btn" class="btn-primary">Ask /btw</button>
      </div>
    </div>
  </div>
  <script>${jsCode}</script>
</body>
</html>`;

  fs.writeFileSync(path.join('dist', 'app.html'), html, 'utf8');
  console.log('Built dist/server.cjs and dist/app.html');
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
