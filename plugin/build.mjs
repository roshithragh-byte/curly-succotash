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
  const cssCode = fs.readFileSync(path.join('src', 'ui', 'styles.css'), 'utf8');

  // 3. Emit single-file HTML (Axiom Engineering Console UI)
  const html = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Axiom</title>
<style>${cssCode}</style>
</head>
<body>
  <div id="closed-screen" class="closed-screen hidden">
    <div id="closed-logo" class="empty-logo" aria-hidden="true"></div>
    <div style="font-weight:600;color:var(--ax-text);">Session cleared and closed</div>
    <div style="font-size:12px;">Axiom history has been discarded.</div>
    <button id="reopen-btn" type="button" class="btn-primary">Reopen Axiom</button>
  </div>

  <div id="shell" class="shell">
    <!-- A. Header (44px compact) -->
    <header class="header">
      <div class="header-left">
        <span id="brand-mark" class="brand-mark" aria-hidden="true"></span>
        <span class="title">Axiom</span>
        <span id="header-status-pill" class="status-pill is-ready" role="status" aria-live="polite">
          <span class="status-dot" aria-hidden="true"></span>
          <span id="header-status-label">Ready</span>
        </span>
      </div>
      <div class="header-right">
        <button
          id="model-chip-btn"
          type="button"
          class="model-chip-btn"
          aria-expanded="false"
          aria-controls="model-popover"
          aria-haspopup="dialog"
          title="Switch provider or model"
        >
          <span id="model-chip-label" class="model-chip-label">Select model</span>
          <span id="model-chip-chev" aria-hidden="true"></span>
        </button>
        <button id="clear-btn" type="button" class="btn-icon" title="New conversation" aria-label="New conversation"></button>
        <button id="key-toggle" type="button" class="btn-icon" title="Settings" aria-label="Open Axiom settings"></button>
        <button id="min-btn" type="button" class="btn-icon" title="Minimize" aria-label="Minimize panel"></button>
        <button id="close-btn" type="button" class="btn-icon" title="Close session" aria-label="Close session"></button>
      </div>
    </header>

    <!-- Floating Translucent Model Selector Popover -->
    <div id="model-popover-backdrop" class="popover-backdrop hidden" aria-hidden="true"></div>
    <section
      id="model-popover"
      class="model-popover hidden"
      role="dialog"
      aria-label="Provider and model selector"
      aria-modal="false"
    >
      <div class="popover-head">
        <span class="popover-title">Provider &amp; Model</span>
        <span id="popover-conn-count" class="popover-conn-count tabular"></span>
      </div>
      <div class="popover-controls-row">
        <select id="provider-select" aria-label="Inference provider" title="Select inference provider">
          <option value="nvidia">NVIDIA NIM</option>
          <option value="openrouter">OpenRouter</option>
          <option value="huggingface">Hugging Face</option>
        </select>
        <select id="model-select" aria-label="Model">
          <option value="nvidia/nemotron-3.5-lightning-30b-a3b">Loading models...</option>
        </select>
        <button id="fav-model-btn" type="button" class="btn-icon" title="Toggle favorite model" aria-label="Toggle favorite model">☆</button>
        <button id="refresh-models" type="button" class="btn-icon" title="Refresh live models" aria-label="Refresh live models"></button>
        <label class="chk-label" title="Include embedding, safety, and utility models">
          <input id="show-all-models" type="checkbox" /> All
        </label>
      </div>
      <div id="model-badges" class="hidden" style="padding:5px 10px 0;"></div>
      <div id="model-popover-body" class="popover-body"></div>
      <div class="popover-foot">
        <button id="popover-settings-btn" type="button" class="popover-foot-link"></button>
        <span class="kbd-hint">Esc to close</span>
      </div>
    </section>

    <!-- B. Context Workspace Bar & Expanded Drawer -->
    <section id="context-bar" class="context-bar" aria-label="Context workspace">
      <div class="context-bar-row">
        <button
          id="context-toggle"
          type="button"
          class="context-toggle-btn"
          aria-expanded="false"
          aria-controls="context-wrap"
        >
          <span id="context-layers-icon" aria-hidden="true"></span>
          <span>Context</span>
          <span id="context-count-badge" class="context-count tabular">0 selected</span>
          <span id="context-chev-icon" class="chev-icon" aria-hidden="true"></span>
        </button>
        <div class="budget-inline">
          <span id="context-budget-text" class="budget-text tabular">0 B / 32 KB</span>
          <div
            class="budget-track"
            role="progressbar"
            aria-label="Context budget usage"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow="0"
            id="context-budget-bar"
          >
            <div id="context-budget-fill" class="budget-fill"></div>
          </div>
        </div>
      </div>

      <div id="context-chips-row" class="context-chips-row"></div>

      <div id="context-wrap" class="context-drawer hidden">
        <div class="context-drawer-head">
          <span id="context-drawer-subtitle">Included in next request</span>
          <div style="display:flex;align-items:center;gap:4px;">
            <button id="snapshot-btn" type="button" class="btn-xs btn-ghost" title="Attach read-only workspace snapshot">Snapshot</button>
            <button id="browse-context-btn" type="button" class="btn-xs btn-ghost" title="Browse supported context sources">Browse</button>
            <button id="clear-context-btn" type="button" class="btn-danger-ghost hidden" title="Remove all context items">Clear all</button>
          </div>
        </div>

        <div id="context-preview" class="ctx-item-list"></div>

        <div class="ctx-manual-editor">
          <label for="context-box" class="ctx-label">
            <span>Manual snippet</span>
            <span style="font-size:10.5px;color:var(--ax-text-subtle);">Redacted before send</span>
          </label>
          <textarea id="context-box" rows="2" placeholder="Paste a code snippet or note to attach as manual context..."></textarea>
        </div>

        <div id="external-notice" class="ctx-notice hidden" role="note"></div>
      </div>
    </section>

    <!-- Provider Unavailable Banner (mutually exclusive with active request) -->
    <div id="unavailable-banner" class="unavailable-banner hidden" role="alert">
      <span id="unavailable-text" style="min-width:0;overflow:hidden;text-overflow:ellipsis;"></span>
      <button id="unavailable-action" type="button" class="btn-xs btn-warn" style="flex-shrink:0;">Configure key</button>
    </div>

    <!-- C. Conversation Region -->
    <main id="messages" class="messages" aria-live="polite"></main>

    <!-- D. Translucent Sticky Composer Dock -->
    <div id="composer" class="composer-dock">
      <div id="composer-frame" class="composer-frame">
        <div class="composer-top">
          <span id="composer-context-summary" class="composer-top-context tabular">Context: None attached</span>
          <span id="composer-state-label" class="composer-state-label">Ready</span>
        </div>
        <textarea
          id="prompt-input"
          rows="2"
          aria-label="Side question"
          placeholder="Ask Axiom about your workspace..."
        ></textarea>
        <div class="composer-bottom">
          <div class="composer-tools-left">
            <select id="mode-select" class="composer-select" aria-label="Prompt preset" title="Prompt preset">
              <option value="quick">Quick</option>
              <option value="explain">Explain</option>
              <option value="debug">Debug</option>
              <option value="review">Review</option>
              <option value="compare">Compare</option>
              <option value="research">Research</option>
              <option value="workspace">Workspace</option>
            </select>
            <select id="length-select" class="composer-select" aria-label="Answer length" title="Answer length">
              <option value="concise">Concise</option>
              <option value="standard">Standard</option>
              <option value="detailed">Detailed</option>
            </select>
            <span id="composer-note" class="composer-note hidden"></span>
          </div>
          <div class="composer-tools-right">
            <span id="composer-kbd-hint" class="kbd-hint">↵ Send</span>
            <button id="composer-retry-btn" type="button" class="btn-primary btn-xs hidden"></button>
            <button id="cancel-btn" type="button" class="btn-stop btn-xs hidden">Stop</button>
            <button id="send-btn" type="button" class="btn-primary btn-xs" aria-label="Send message">Ask</button>
          </div>
        </div>
      </div>
    </div>

    <!-- E. Context Browser View (Overlay) -->
    <section id="context-browser" class="pane-view hidden" role="dialog" aria-label="Select workspace context">
      <header class="pane-header">
        <div class="pane-header-left">
          <button id="browser-back-btn" type="button" class="btn-icon" aria-label="Back to workspace"></button>
          <div class="pane-title-wrap">
            <span class="pane-title">Select context</span>
            <span id="browser-status-sub" class="pane-subtitle tabular">0 active</span>
          </div>
        </div>
        <button id="browser-done-btn" type="button" class="btn-primary btn-xs"></button>
      </header>
      <div class="pane-body">
        <div class="search-wrap">
          <span id="browser-search-icon" class="search-icon" aria-hidden="true"></span>
          <input id="browser-search-input" type="search" aria-label="Filter context sources" placeholder="Filter workspace files or attached sources..." />
        </div>
        <div class="filter-pills" role="tablist" aria-label="Filter context source type">
          <button type="button" role="tab" class="filter-pill is-active" data-filter="all" aria-selected="true">All</button>
          <button type="button" role="tab" class="filter-pill" data-filter="workspace" aria-selected="false">Workspace</button>
          <button type="button" role="tab" class="filter-pill" data-filter="modified" aria-selected="false">Git modified</button>
          <button type="button" role="tab" class="filter-pill" data-filter="attached" aria-selected="false">Attached</button>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
          <span style="font-size:11px;color:var(--ax-text-muted);">Supported: manual snippet, snapshot, file excerpt</span>
          <button id="browser-refresh-snap" type="button" class="btn-xs btn-ghost"></button>
        </div>
        <div id="browser-error" class="msg-error-note hidden" role="alert"></div>
        <div id="browser-list" style="display:flex;flex-direction:column;gap:10px;"></div>
      </div>
      <footer class="pane-footer">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-family:var(--ax-font-mono);font-size:11px;">
          <span id="browser-budget-summary" class="tabular" style="color:var(--ax-text-muted);">0 B / 32 KB</span>
          <span id="browser-budget-pct" class="tabular" style="color:var(--ax-secondary);">0% budget</span>
        </div>
        <div class="budget-track" style="width:100%;">
          <div id="browser-budget-fill" class="budget-fill"></div>
        </div>
      </footer>
    </section>

    <!-- F. Settings View (Overlay) -->
    <section id="settings-view" class="pane-view hidden" role="dialog" aria-label="Axiom settings">
      <header class="pane-header">
        <div class="pane-header-left">
          <button id="settings-back-btn" type="button" class="btn-icon" aria-label="Back to workspace"></button>
          <span class="pane-title">Axiom settings</span>
        </div>
        <span style="font-family:var(--ax-font-mono);font-size:11px;color:var(--ax-text-muted);">aux_pane</span>
      </header>
      <div class="pane-body">
        <!-- Section 1: Providers & Credentials -->
        <div id="key-panel" class="settings-section hidden">
          <div class="settings-section-head">
            <h2 class="settings-section-title">Providers &amp; credentials</h2>
            <span id="settings-configured-count" style="font-family:var(--ax-font-mono);font-size:11px;color:var(--ax-success);"></span>
          </div>

          <!-- Active provider credential form (preserves #key-input, #key-save, #key-error IDs) -->
          <div id="active-provider-card" class="provider-card is-active-provider">
            <div class="provider-card-head">
              <span class="provider-card-name">
                <span id="active-provider-dot" class="status-dot"></span>
                <span id="active-provider-name">NVIDIA NIM</span>
              </span>
              <span id="active-provider-status" class="provider-card-status">Not set</span>
            </div>
            <label for="key-input" style="font-size:11px;color:var(--ax-text-muted);">API key (stored masked, never logged)</label>
            <div class="key-row">
              <div class="key-input-wrap">
                <input id="key-input" type="password" autocomplete="off" spellcheck="false" placeholder="Paste NVIDIA_API_KEY (nvapi-...) from build.nvidia.com" />
                <button id="key-reveal-btn" type="button" class="key-eye-btn" aria-label="Show API key" title="Show API key"></button>
              </div>
              <button id="key-save" type="button" class="btn-primary">Save</button>
            </div>
            <div id="key-error" class="msg-error-note hidden" role="alert"></div>
          </div>

          <div id="other-providers-list" style="display:flex;flex-direction:column;gap:6px;"></div>
        </div>

        <!-- Section 2: Workspace & Defaults -->
        <div class="settings-section">
          <div class="settings-section-head">
            <h2 class="settings-section-title">Defaults</h2>
          </div>
          <div class="settings-row">
            <div class="settings-row-text">
              <span class="settings-row-label">Prompt preset</span>
              <span class="settings-row-sub">Guides response style for side questions</span>
            </div>
            <select id="settings-mode-select" aria-label="Default prompt preset"></select>
          </div>
          <div class="settings-row">
            <div class="settings-row-text">
              <span class="settings-row-label">Answer length</span>
              <span class="settings-row-sub">Controls conciseness of responses</span>
            </div>
            <select id="settings-length-select" aria-label="Default answer length"></select>
          </div>
        </div>

        <!-- Section 3: Appearance -->
        <div class="settings-section">
          <div class="settings-section-head">
            <h2 class="settings-section-title">Appearance</h2>
          </div>
          <div class="segmented-control" role="radiogroup" aria-label="Theme appearance">
            <button type="button" class="seg-btn is-active" data-theme-choice="dark" role="radio" aria-checked="true">Dark</button>
            <button type="button" class="seg-btn" data-theme-choice="light" role="radio" aria-checked="false">Light</button>
            <button type="button" class="seg-btn" data-theme-choice="host" role="radio" aria-checked="false">Match IDE</button>
          </div>
        </div>

        <!-- Section 4: Local History -->
        <div class="settings-section" style="margin-top:auto;padding-top:10px;border-top:1px solid var(--ax-border);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span style="font-size:11px;color:var(--ax-text-subtle);">Axiom · aux_pane</span>
            <button id="settings-reset-history" type="button" class="btn-danger-ghost">Reset local history</button>
          </div>
        </div>
      </div>
    </section>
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
