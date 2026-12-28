import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { MAX_CONTEXT_BYTES } from './config/limits.ts';
import type { ProviderId } from './config/policy.ts';
import { redactSecrets } from './config/redaction.ts';
import type { ContextItem } from './context/types.ts';
import { FALLBACK_CHAT_MODELS } from './providers/nvidia-models.ts';
import { axiomMarkSvg, ICONS } from './ui/icons.ts';
import { renderSafeMarkdown } from './ui/markdown.ts';
import {
  ANSWER_LENGTHS,
  createBtwUiController,
  formatExternalTransmissionNotice,
  PROMPT_PRESETS,
  type AnswerLength,
  type ModelInfo,
  type PromptPreset,
  type ToolCallResult,
  type Turn,
} from './ui/state.ts';

const PROVIDERS: ReadonlyArray<{ id: ProviderId; name: string; keyPlaceholder: string }> = [
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    keyPlaceholder: 'Paste NVIDIA_API_KEY (nvapi-...) from build.nvidia.com',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    keyPlaceholder: 'Paste OPENROUTER_API_KEY (sk-or-...) from openrouter.ai',
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    keyPlaceholder: 'Paste HF_TOKEN (hf_...) from huggingface.co',
  },
];

const SUGGESTED_PROMPTS: ReadonlyArray<{
  label: string;
  mode: PromptPreset;
  prompt: string;
  icon: () => string;
}> = [
  {
    label: 'Diagnose active issue or error',
    mode: 'debug',
    prompt: 'Analyze the attached context and identify the root cause and minimal fix.',
    icon: () => ICONS.bug(14),
  },
  {
    label: 'Review attached changes for risks',
    mode: 'review',
    prompt: 'Review the selected context for correctness, edge cases, and security risks.',
    icon: () => ICONS.gitBranch(14),
  },
  {
    label: 'Explain architecture & data flow',
    mode: 'explain',
    prompt: 'Summarize the architecture and key control flow of the selected context.',
    icon: () => ICONS.fileText(14),
  },
];

type WorkspaceSnapshotData = {
  cwd?: string;
  git_branch?: string;
  modified_files?: string[];
  top_level_entries?: string[];
};

const app = new App({ name: 'Axiom', version: '1.2.0' }, {});

let isMinimized = false;
let loadModelsGen = 0;
let isPopoverOpen = false;
let isSettingsOpen = false;
let settingsDismissed = false;
let hasAutoOpenedSettings = false;
let hasReceivedToolResult = false;
let isBrowserOpen = false;
let isContextExpanded = false;
let isKeyRevealed = false;
let isPromptFocused = false;
let themePreference: 'dark' | 'light' | 'host' = 'dark';
let hostTheme: 'dark' | 'light' = 'dark';

let chatModels: string[] = [...FALLBACK_CHAT_MODELS];
let allModels: string[] = [...FALLBACK_CHAT_MODELS];
const providerModelsCache: Record<ProviderId, string[]> = {
  nvidia: [...FALLBACK_CHAT_MODELS],
  openrouter: [],
  huggingface: [],
};

// Context browser state (snapshot + pending selection staging)
let latestSnapshot: WorkspaceSnapshotData | null = null;
let browserFilter: 'all' | 'workspace' | 'modified' | 'attached' = 'all';
let browserSearch = '';
let pendingToggleMap = new Map<string, boolean>(); // itemId -> desired selected state
let pendingFilePaths = new Set<string>(); // workspace paths queued to fetch on Done
let browserError: string | null = null;
let browserLoading = false;

const el = {
  shell: document.getElementById('shell') as HTMLDivElement,
  closedScreen: document.getElementById('closed-screen') as HTMLDivElement,
  closedLogo: document.getElementById('closed-logo') as HTMLDivElement,
  reopenBtn: document.getElementById('reopen-btn') as HTMLButtonElement,

  brandMark: document.getElementById('brand-mark') as HTMLSpanElement,
  headerStatusPill: document.getElementById('header-status-pill') as HTMLSpanElement,
  headerStatusLabel: document.getElementById('header-status-label') as HTMLSpanElement,
  modelChipBtn: document.getElementById('model-chip-btn') as HTMLButtonElement,
  modelChipLabel: document.getElementById('model-chip-label') as HTMLSpanElement,
  modelChipChev: document.getElementById('model-chip-chev') as HTMLSpanElement,
  clearBtn: document.getElementById('clear-btn') as HTMLButtonElement,
  keyToggle: document.getElementById('key-toggle') as HTMLButtonElement,
  minBtn: document.getElementById('min-btn') as HTMLButtonElement,
  closeBtn: document.getElementById('close-btn') as HTMLButtonElement,

  modelPopoverBackdrop: document.getElementById('model-popover-backdrop') as HTMLDivElement,
  modelPopover: document.getElementById('model-popover') as HTMLElement,
  popoverConnCount: document.getElementById('popover-conn-count') as HTMLSpanElement,
  modelPopoverBody: document.getElementById('model-popover-body') as HTMLDivElement,
  popoverSettingsBtn: document.getElementById('popover-settings-btn') as HTMLButtonElement,
  providerSelect: document.getElementById('provider-select') as HTMLSelectElement,
  modelSelect: document.getElementById('model-select') as HTMLSelectElement,
  favModelBtn: document.getElementById('fav-model-btn') as HTMLButtonElement,
  refreshModelsBtn: document.getElementById('refresh-models') as HTMLButtonElement,
  showAllModels: document.getElementById('show-all-models') as HTMLInputElement,
  modelBadges: document.getElementById('model-badges') as HTMLDivElement,

  contextBar: document.getElementById('context-bar') as HTMLElement,
  contextToggle: document.getElementById('context-toggle') as HTMLButtonElement,
  contextLayersIcon: document.getElementById('context-layers-icon') as HTMLSpanElement,
  contextCountBadge: document.getElementById('context-count-badge') as HTMLSpanElement,
  contextChevIcon: document.getElementById('context-chev-icon') as HTMLSpanElement,
  contextBudgetText: document.getElementById('context-budget-text') as HTMLSpanElement,
  contextBudgetBar: document.getElementById('context-budget-bar') as HTMLDivElement,
  contextBudgetFill: document.getElementById('context-budget-fill') as HTMLDivElement,
  contextChipsRow: document.getElementById('context-chips-row') as HTMLDivElement,
  contextWrap: document.getElementById('context-wrap') as HTMLDivElement,
  contextDrawerSubtitle: document.getElementById('context-drawer-subtitle') as HTMLSpanElement,
  snapshotBtn: document.getElementById('snapshot-btn') as HTMLButtonElement,
  browseContextBtn: document.getElementById('browse-context-btn') as HTMLButtonElement,
  clearContextBtn: document.getElementById('clear-context-btn') as HTMLButtonElement,
  contextBox: document.getElementById('context-box') as HTMLTextAreaElement,
  contextPreview: document.getElementById('context-preview') as HTMLDivElement,
  externalNotice: document.getElementById('external-notice') as HTMLDivElement,

  unavailableBanner: document.getElementById('unavailable-banner') as HTMLDivElement,
  unavailableText: document.getElementById('unavailable-text') as HTMLSpanElement,
  unavailableAction: document.getElementById('unavailable-action') as HTMLButtonElement,

  messages: document.getElementById('messages') as HTMLElement,

  composer: document.getElementById('composer') as HTMLDivElement,
  composerFrame: document.getElementById('composer-frame') as HTMLDivElement,
  composerContextSummary: document.getElementById('composer-context-summary') as HTMLSpanElement,
  composerStateLabel: document.getElementById('composer-state-label') as HTMLSpanElement,
  promptInput: document.getElementById('prompt-input') as HTMLTextAreaElement,
  modeSelect: document.getElementById('mode-select') as HTMLSelectElement,
  lengthSelect: document.getElementById('length-select') as HTMLSelectElement,
  composerNote: document.getElementById('composer-note') as HTMLSpanElement,
  composerKbdHint: document.getElementById('composer-kbd-hint') as HTMLSpanElement,
  composerRetryBtn: document.getElementById('composer-retry-btn') as HTMLButtonElement,
  cancelBtn: document.getElementById('cancel-btn') as HTMLButtonElement,
  sendBtn: document.getElementById('send-btn') as HTMLButtonElement,

  contextBrowser: document.getElementById('context-browser') as HTMLElement,
  browserBackBtn: document.getElementById('browser-back-btn') as HTMLButtonElement,
  browserStatusSub: document.getElementById('browser-status-sub') as HTMLSpanElement,
  browserDoneBtn: document.getElementById('browser-done-btn') as HTMLButtonElement,
  browserSearchIcon: document.getElementById('browser-search-icon') as HTMLSpanElement,
  browserSearchInput: document.getElementById('browser-search-input') as HTMLInputElement,
  browserRefreshSnap: document.getElementById('browser-refresh-snap') as HTMLButtonElement,
  browserError: document.getElementById('browser-error') as HTMLDivElement,
  browserList: document.getElementById('browser-list') as HTMLDivElement,
  browserBudgetSummary: document.getElementById('browser-budget-summary') as HTMLSpanElement,
  browserBudgetPct: document.getElementById('browser-budget-pct') as HTMLSpanElement,
  browserBudgetFill: document.getElementById('browser-budget-fill') as HTMLDivElement,

  settingsView: document.getElementById('settings-view') as HTMLElement,
  settingsBackBtn: document.getElementById('settings-back-btn') as HTMLButtonElement,
  settingsConfiguredCount: document.getElementById('settings-configured-count') as HTMLSpanElement,
  keyPanel: document.getElementById('key-panel') as HTMLDivElement,
  activeProviderCard: document.getElementById('active-provider-card') as HTMLDivElement,
  activeProviderDot: document.getElementById('active-provider-dot') as HTMLSpanElement,
  activeProviderName: document.getElementById('active-provider-name') as HTMLSpanElement,
  activeProviderStatus: document.getElementById('active-provider-status') as HTMLSpanElement,
  keyInput: document.getElementById('key-input') as HTMLInputElement,
  keyRevealBtn: document.getElementById('key-reveal-btn') as HTMLButtonElement,
  keySave: document.getElementById('key-save') as HTMLButtonElement,
  keyError: document.getElementById('key-error') as HTMLDivElement,
  otherProvidersList: document.getElementById('other-providers-list') as HTMLDivElement,
  settingsModeSelect: document.getElementById('settings-mode-select') as HTMLSelectElement,
  settingsLengthSelect: document.getElementById('settings-length-select') as HTMLSelectElement,
  settingsResetHistory: document.getElementById('settings-reset-history') as HTMLButtonElement,
};

function initStaticIconsAndOptions(): void {
  el.brandMark.innerHTML = axiomMarkSvg(14);
  el.closedLogo.innerHTML = axiomMarkSvg(18);
  el.modelChipChev.innerHTML = ICONS.chevronDown(12);
  el.clearBtn.innerHTML = ICONS.squarePen(14);
  el.keyToggle.innerHTML = ICONS.settings(14);
  el.minBtn.innerHTML = ICONS.minimize(13);
  el.closeBtn.innerHTML = ICONS.x(14);
  el.refreshModelsBtn.innerHTML = ICONS.rotateCw(13);
  el.popoverSettingsBtn.innerHTML = `${ICONS.sliders(12)}<span>Configure providers</span>`;
  el.contextLayersIcon.innerHTML = ICONS.layers(13);
  el.contextChevIcon.innerHTML = ICONS.chevronRight(12);
  el.browserBackBtn.innerHTML = ICONS.arrowLeft(14);
  el.browserDoneBtn.innerHTML = `${ICONS.check(12)}<span>Done</span>`;
  el.browserSearchIcon.innerHTML = ICONS.search(13);
  el.browserRefreshSnap.innerHTML = `${ICONS.rotateCw(11)}<span>Refresh files</span>`;
  el.settingsBackBtn.innerHTML = ICONS.arrowLeft(14);
  el.keyRevealBtn.innerHTML = ICONS.eye(13);
  el.composerRetryBtn.innerHTML = `${ICONS.rotateCw(11)}<span>Retry</span>`;
  el.sendBtn.innerHTML = `${ICONS.arrowUp(13)}<span>Ask</span>`;
  el.cancelBtn.innerHTML = `${ICONS.squareStop(10)}<span>Stop</span>`;

  for (const p of PROMPT_PRESETS) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    el.settingsModeSelect.appendChild(opt);
  }
  for (const l of ANSWER_LENGTHS) {
    const opt = document.createElement('option');
    opt.value = l.id;
    opt.textContent = l.label;
    el.settingsLengthSelect.appendChild(opt);
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb >= 10 ? `${kb.toFixed(0)} KB` : `${kb.toFixed(1)} KB`;
}

function formatTime(ts?: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '';
  }
}

function providerMeta(id: ProviderId) {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];
}

function shortModelName(modelId: string): string {
  if (!modelId) return 'Select model';
  const parts = modelId.split('/');
  return parts.length > 1 ? parts[parts.length - 1] : modelId;
}

function approxBytes(str: string): number {
  return new TextEncoder().encode(str).length;
}

function applyThemeChoice(choice: 'dark' | 'light' | 'host'): void {
  themePreference = choice;
  const resolved = choice === 'host' ? hostTheme : choice;
  document.documentElement.setAttribute('data-theme', resolved);
  document.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((btn) => {
    const active = btn.dataset.themeChoice === choice;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', String(active));
  });
}

function setKeyReveal(revealed: boolean): void {
  isKeyRevealed = revealed;
  el.keyInput.type = revealed ? 'text' : 'password';
  el.keyRevealBtn.innerHTML = revealed ? ICONS.eyeOff(13) : ICONS.eye(13);
  el.keyRevealBtn.setAttribute('aria-label', revealed ? 'Hide API key' : 'Show API key');
  el.keyRevealBtn.title = revealed ? 'Hide API key' : 'Show API key';
}

function setPopoverOpen(open: boolean): void {
  isPopoverOpen = open;
  el.modelPopover.classList.toggle('hidden', !open);
  el.modelPopoverBackdrop.classList.toggle('hidden', !open);
  el.modelChipBtn.setAttribute('aria-expanded', String(open));
  el.modelChipChev.innerHTML = open ? ICONS.chevronUp(12) : ICONS.chevronDown(12);
  if (open) {
    renderModelPopoverBody();
  }
}

function setContextExpanded(expanded: boolean): void {
  isContextExpanded = expanded;
  el.contextWrap.classList.toggle('hidden', !expanded);
  el.contextToggle.setAttribute('aria-expanded', String(expanded));
}

function setSettingsOpen(open: boolean): void {
  isSettingsOpen = open;
  el.settingsView.classList.toggle('hidden', !open);
  el.keyPanel.classList.toggle('hidden', !open);
  if (open) {
    setPopoverOpen(false);
    setBrowserOpen(false);
    el.settingsModeSelect.value = controller.state.mode;
    el.settingsLengthSelect.value = controller.state.length;
    renderSettingsProviders();
  } else {
    // Always re-mask API key input when leaving settings
    setKeyReveal(false);
  }
}

function setBrowserOpen(open: boolean): void {
  isBrowserOpen = open;
  el.contextBrowser.classList.toggle('hidden', !open);
  if (open) {
    setPopoverOpen(false);
    setSettingsOpen(false);
    pendingToggleMap = new Map();
    pendingFilePaths = new Set();
    browserError = null;
    renderContextBrowser();
    if (!latestSnapshot) {
      void fetchSnapshotForBrowser();
    }
  }
}

const controller = createBtwUiController(
  {
    callServerTool: (params) =>
      app.callServerTool(params) as Promise<ToolCallResult>,
    sendMessage: (params) => app.sendMessage(params),
  },
  () => {
    syncAllUi();
  }
);

function syncAllUi(): void {
  syncHeaderStatus();
  syncComposerUi();
  renderContextBar();
  renderMessages();
  updateKeyUi();
  if (isPopoverOpen) renderModelPopoverBody();
  if (isBrowserOpen) renderContextBrowser();
  if (isSettingsOpen) renderSettingsProviders();
}

function syncHeaderStatus(): void {
  const { isSending, isCancelling, requestStatus, hasApiKey, keyError, provider, lastFailedRequest, history } =
    controller.state;
  const lastTurn = history.at(-1);

  el.headerStatusPill.classList.remove('is-ready', 'is-busy', 'is-warn', 'is-error');
  if (isCancelling) {
    el.headerStatusPill.classList.add('is-warn');
    el.headerStatusLabel.textContent = 'Stopping';
  } else if (isSending) {
    el.headerStatusPill.classList.add('is-busy');
    el.headerStatusLabel.textContent = 'Analyzing';
  } else if (requestStatus === 'error' || requestStatus === 'timeout') {
    el.headerStatusPill.classList.add('is-error');
    const code = lastTurn?.errorHttpStatus ? `Error ${lastTurn.errorHttpStatus}` : requestStatus === 'timeout' ? 'Timeout' : 'Failed';
    el.headerStatusLabel.textContent = code;
  } else if (requestStatus === 'cancelled') {
    el.headerStatusPill.classList.add('is-warn');
    el.headerStatusLabel.textContent = 'Cancelled';
  } else if (!hasApiKey || keyError) {
    el.headerStatusPill.classList.add('is-warn');
    el.headerStatusLabel.textContent = 'Key needed';
  } else {
    el.headerStatusPill.classList.add('is-ready');
    el.headerStatusLabel.textContent = 'Ready';
  }

  // Unavailable banner (mutually exclusive with active sending state)
  const showUnavailable = !isSending && (!hasApiKey || Boolean(keyError));
  el.unavailableBanner.classList.toggle('hidden', !showUnavailable);
  if (showUnavailable) {
    const pName = providerMeta(provider).name;
    el.unavailableText.textContent = keyError
      ? keyError
      : `Missing API key for ${pName}.`;
  }

  // Update model chip
  el.modelChipLabel.textContent = shortModelName(el.modelSelect.value);
  el.modelChipBtn.title = `${providerMeta(provider).name} · ${el.modelSelect.value || 'No model selected'}`;

  // Suppress unused warning when lastFailedRequest is referenced by composer/messages
  void lastFailedRequest;
}

function renderContextBar(): void {
  const items = controller.state.contextItems;
  const preview = controller.getContextPreview();
  const selectedCount = preview.includedSources.length;
  const pct = Math.min(100, Math.round((preview.totalBytes / MAX_CONTEXT_BYTES) * 100));

  el.contextCountBadge.textContent = `${selectedCount} selected`;
  el.contextBudgetText.textContent = `${formatBytes(preview.totalBytes)} / ${formatBytes(MAX_CONTEXT_BYTES)}`;
  el.contextBudgetBar.setAttribute('aria-valuenow', String(pct));
  el.contextBudgetFill.style.width = `${pct}%`;
  el.contextBudgetFill.classList.toggle('is-warn', pct >= 70 && pct < 92);
  el.contextBudgetFill.classList.toggle('is-full', pct >= 92);

  // Composer top summary
  if (selectedCount === 0) {
    el.composerContextSummary.textContent = 'Context: None attached';
  } else {
    const label = selectedCount === 1 ? '1 item' : `${selectedCount} items`;
    el.composerContextSummary.textContent = `Context: ${label} (${formatBytes(preview.totalBytes)})`;
  }

  // Chips row
  el.contextChipsRow.innerHTML = '';
  for (const item of items) {
    if (item.selected !== true) continue;
    const chip = document.createElement('span');
    chip.className = 'ctx-chip';
    chip.title = `${item.label} (${item.type})`;

    const iconSpan = document.createElement('span');
    iconSpan.innerHTML =
      item.type === 'workspace_snapshot'
        ? ICONS.folderGit(11)
        : item.type === 'file_excerpt'
          ? ICONS.fileCode(11)
          : ICONS.fileText(11);
    iconSpan.style.color = 'var(--ax-primary)';
    iconSpan.style.display = 'flex';
    chip.appendChild(iconSpan);

    const lbl = document.createElement('span');
    lbl.className = 'ctx-chip-label';
    lbl.textContent = item.label.replace(/^File:\s*/, '');
    chip.appendChild(lbl);

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'ctx-chip-rm';
    rm.setAttribute('aria-label', `Remove ${item.label} from context`);
    rm.innerHTML = ICONS.x(10);
    rm.onclick = () => {
      if (item.id === 'manual') el.contextBox.value = '';
      controller.removeContextItem(item.id);
    };
    chip.appendChild(rm);
    el.contextChipsRow.appendChild(chip);
  }

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'ctx-add-chip';
  addBtn.innerHTML = `${ICONS.plus(11)}<span>Add</span>`;
  addBtn.setAttribute('aria-label', 'Add workspace context');
  addBtn.onclick = () => setBrowserOpen(true);
  el.contextChipsRow.appendChild(addBtn);

  // Expanded drawer contents
  el.contextDrawerSubtitle.textContent =
    items.length === 0
      ? 'No context attached'
      : `Included in next request · ${selectedCount}/${items.length}`;
  el.clearContextBtn.classList.toggle('hidden', items.length === 0);

  el.contextPreview.innerHTML = '';
  if (items.length === 0) {
    el.externalNotice.textContent = '';
    el.externalNotice.classList.add('hidden');
    return;
  }

  for (const item of items) {
    const isSelected = item.selected === true;
    const card = document.createElement('div');
    card.className = `ctx-item-card${isSelected ? ' is-selected' : ''}`;

    const top = document.createElement('div');
    top.className = 'ctx-item-top';

    const left = document.createElement('label');
    left.className = 'ctx-item-check';
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = isSelected;
    chk.setAttribute('aria-label', `Include ${item.label}`);
    chk.onchange = () => controller.toggleContextItem(item.id);
    left.appendChild(chk);

    const title = document.createElement('span');
    title.className = 'ctx-item-title';
    title.textContent = item.label;
    left.appendChild(title);
    top.appendChild(left);

    const right = document.createElement('div');
    right.className = 'ctx-item-meta-right';

    const tag = document.createElement('span');
    tag.className = `ctx-type-tag${item.type === 'manual' ? ' is-manual' : ''}${!isSelected ? ' is-excluded' : ''}`;
    tag.textContent = isSelected
      ? item.type === 'workspace_snapshot'
        ? 'Workspace'
        : item.type === 'file_excerpt'
          ? 'File'
          : 'Manual'
      : 'Excluded';
    right.appendChild(tag);

    const bytesSpan = document.createElement('span');
    bytesSpan.className = 'ctx-item-bytes tabular';
    bytesSpan.textContent = formatBytes(approxBytes(item.content));
    right.appendChild(bytesSpan);

    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'ctx-chip-rm';
    rmBtn.title = 'Remove context source';
    rmBtn.setAttribute('aria-label', `Remove ${item.label}`);
    rmBtn.innerHTML = ICONS.x(11);
    rmBtn.onclick = () => {
      if (item.id === 'manual') el.contextBox.value = '';
      controller.removeContextItem(item.id);
    };
    right.appendChild(rmBtn);

    top.appendChild(right);
    card.appendChild(top);
    el.contextPreview.appendChild(card);
  }

  const summary = document.createElement('div');
  summary.className = 'ctx-summary-line tabular';
  const parts = [`Selected: ${preview.includedSources.length}/${items.length}`, formatBytes(preview.totalBytes)];
  if (preview.redactedCount > 0) parts.push(`${preview.redactedCount} redacted`);
  if (preview.truncated) parts.push('truncated');
  summary.textContent = parts.join(' · ');
  el.contextPreview.appendChild(summary);

  if (preview.includedSources.length > 0 && preview.formattedText) {
    const pre = document.createElement('pre');
    pre.id = 'context-redacted-preview';
    pre.className = 'ctx-redacted-box';
    pre.textContent = preview.formattedText;
    el.contextPreview.appendChild(pre);

    el.externalNotice.innerHTML = ICONS.shieldAlert(13);
    const noticeSpan = document.createElement('span');
    noticeSpan.textContent = formatExternalTransmissionNotice(
      controller.state.provider,
      preview.redactedCount
    );
    el.externalNotice.appendChild(noticeSpan);
    el.externalNotice.classList.remove('hidden');
  } else {
    el.externalNotice.textContent = '';
    el.externalNotice.classList.add('hidden');
  }
}

let lastCancelState: 'hidden' | 'stop' | 'stopping' = 'hidden';
let lastComposerLabel = '';

function syncComposerUi(): void {
  const { isSending, isCancelling, requestStatus, lastFailedRequest } = controller.state;
  const hasDraft = el.promptInput.value.trim().length > 0;
  const isCancelled = !isSending && requestStatus === 'cancelled';
  const isFailed = !isSending && (requestStatus === 'error' || requestStatus === 'timeout');

  el.composerFrame.classList.toggle('is-focused', isPromptFocused && !isSending && !isFailed && !isCancelled);
  el.composerFrame.classList.toggle('is-submitting', isSending);
  el.composerFrame.classList.toggle('is-cancelled', isCancelled);
  el.composerFrame.classList.toggle('is-failed', isFailed);

  el.sendBtn.disabled = isSending || !hasDraft;
  el.sendBtn.classList.toggle('hidden', isSending);

  el.cancelBtn.classList.toggle('hidden', !isSending);
  el.cancelBtn.disabled = isCancelling;
  const nextCancelState: 'hidden' | 'stop' | 'stopping' = !isSending
    ? 'hidden'
    : isCancelling
      ? 'stopping'
      : 'stop';
  if (nextCancelState !== lastCancelState) {
    lastCancelState = nextCancelState;
    if (nextCancelState === 'stopping') {
      el.cancelBtn.innerHTML = `${ICONS.rotateCw(11)}<span>Stopping...</span>`;
    } else if (nextCancelState === 'stop') {
      el.cancelBtn.innerHTML = `${ICONS.squareStop(10)}<span>Stop</span>`;
    }
  }

  const showRetry = isFailed && Boolean(lastFailedRequest);
  el.composerRetryBtn.classList.toggle('hidden', !showRetry);
  el.composerKbdHint.classList.toggle('hidden', isSending || showRetry);

  let nextLabel = 'Ready';
  if (isCancelling) {
    nextLabel = 'Stopping...';
    el.composerNote.textContent = 'Aborting request';
    el.composerNote.classList.remove('hidden');
  } else if (isSending) {
    nextLabel = 'Submitting...';
    el.composerNote.textContent = 'Esc to stop';
    el.composerNote.classList.remove('hidden');
  } else if (isFailed) {
    nextLabel = 'Failed';
    el.composerNote.textContent = 'Draft & context preserved';
    el.composerNote.classList.remove('hidden');
  } else if (isCancelled) {
    nextLabel = 'Cancelled';
    el.composerNote.textContent = 'Stopped · Ready to resend';
    el.composerNote.classList.remove('hidden');
  } else if (isPromptFocused && !hasDraft) {
    nextLabel = 'Typing...';
    el.composerNote.classList.add('hidden');
  } else {
    nextLabel = 'Ready';
    el.composerNote.classList.add('hidden');
  }

  if (nextLabel !== lastComposerLabel) {
    lastComposerLabel = nextLabel;
    if (nextLabel === 'Submitting...') {
      el.composerStateLabel.innerHTML = `<span class="ax-spin" style="display:inline-flex;">${ICONS.rotateCw(10)}</span><span>Submitting...</span>`;
    } else {
      el.composerStateLabel.textContent = nextLabel;
    }
  }

  // Keep mode/length synced across composer & settings
  el.modeSelect.value = controller.state.mode;
  el.lengthSelect.value = controller.state.length;
}

function renderModelBadges(): void {
  const badges = controller.getVerifiedModelBadges(
    controller.state.provider,
    el.modelSelect.value
  );
  el.modelBadges.innerHTML = '';
  el.modelBadges.classList.toggle('hidden', badges.length === 0);
  for (const label of badges) {
    const span = document.createElement('span');
    span.className = 'badge';
    span.textContent = label;
    el.modelBadges.appendChild(span);
  }
  const favs = controller.state.favoriteModels[controller.state.provider] ?? [];
  const isFav = favs.includes(el.modelSelect.value);
  el.favModelBtn.innerHTML = ICONS.star(13, isFav);
  el.favModelBtn.style.color = isFav ? 'var(--ax-warning)' : '';
  el.modelChipLabel.textContent = shortModelName(el.modelSelect.value);
}

function renderModelOptions(): void {
  const previous = el.modelSelect.value;
  const baseList = el.showAllModels.checked && allModels.length > 0 ? allModels : chatModels;
  const list = controller.getOrderedModelIds(controller.state.provider, baseList);
  const favs = new Set(controller.state.favoriteModels[controller.state.provider] ?? []);
  el.modelSelect.innerHTML = '';

  for (const id of list) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = favs.has(id) ? `★ ${id}` : id;
    el.modelSelect.appendChild(opt);
  }

  if (previous && list.includes(previous)) {
    el.modelSelect.value = previous;
  } else if (list.length > 0) {
    el.modelSelect.value = list[0];
  }
  renderModelBadges();
  if (isPopoverOpen) renderModelPopoverBody();
}

function renderModelPopoverBody(): void {
  const { provider: activeProvider, providerStatus, modelCatalog, favoriteModels } = controller.state;
  const connectedCount = PROVIDERS.filter((p) => providerStatus[p.id]).length;
  el.popoverConnCount.innerHTML = `<span class="status-dot" style="background:${connectedCount > 0 ? 'var(--ax-success)' : 'var(--ax-warning)'}"></span><span>${connectedCount} configured</span>`;

  el.modelPopoverBody.innerHTML = '';

  for (const prov of PROVIDERS) {
    const group = document.createElement('div');
    group.className = 'provider-group';

    const connected = Boolean(providerStatus[prov.id]);
    const head = document.createElement('div');
    head.className = `provider-group-head${!connected ? ' is-missing' : ''}`;

    const switchBtn = document.createElement('button');
    switchBtn.type = 'button';
    switchBtn.className = 'provider-group-btn';
    switchBtn.innerHTML = `<span class="status-dot" style="background:${connected ? 'var(--ax-success)' : 'var(--ax-warning)'}"></span><span>${prov.name} · ${connected ? 'Key configured' : 'Key missing'}</span>`;
    switchBtn.onclick = () => {
      if (controller.state.provider !== prov.id) {
        el.providerSelect.value = prov.id;
        controller.setProvider(prov.id);
        void loadModels();
      }
    };
    head.appendChild(switchBtn);

    if (prov.id === activeProvider) {
      const activeTag = document.createElement('span');
      activeTag.className = 'provider-group-active';
      activeTag.textContent = 'Active';
      head.appendChild(activeTag);
    }
    group.appendChild(head);

    if (!connected && prov.id !== activeProvider) {
      const offlineCard = document.createElement('div');
      offlineCard.className = 'model-offline-card';
      const txt = document.createElement('span');
      txt.style.color = 'var(--ax-text-muted)';
      txt.textContent = `Configure ${prov.name} API key in Settings`;
      offlineCard.appendChild(txt);
      const cfgBtn = document.createElement('button');
      cfgBtn.type = 'button';
      cfgBtn.className = 'btn-xs btn-warn';
      cfgBtn.textContent = 'Set key';
      cfgBtn.onclick = () => {
        el.providerSelect.value = prov.id;
        el.keyInput.value = '';
        setKeyReveal(false);
        controller.setProvider(prov.id);
        setSettingsOpen(true);
      };
      offlineCard.appendChild(cfgBtn);
      group.appendChild(offlineCard);
      el.modelPopoverBody.appendChild(group);
      continue;
    }

    const catalog = modelCatalog[prov.id] ?? [];
    const baseIds =
      prov.id === activeProvider
        ? controller.getOrderedModelIds(
            prov.id,
            el.showAllModels.checked && allModels.length > 0 ? allModels : chatModels
          )
        : providerModelsCache[prov.id] ?? [];
    const favs = new Set(favoriteModels[prov.id] ?? []);

    if (baseIds.length === 0) {
      const emptyRow = document.createElement('button');
      emptyRow.type = 'button';
      emptyRow.className = 'model-option-row';
      emptyRow.innerHTML = `<div class="model-option-info"><span class="model-option-sub">Select ${prov.name} to load available models</span></div>`;
      emptyRow.onclick = () => {
        el.providerSelect.value = prov.id;
        controller.setProvider(prov.id);
        void loadModels();
      };
      group.appendChild(emptyRow);
    } else {
      for (const id of baseIds.slice(0, 12)) {
        const isSelected = prov.id === activeProvider && el.modelSelect.value === id;
        const info = catalog.find((m) => m.id === id);
        const badges = controller.getVerifiedModelBadges(prov.id, id);
        const row = document.createElement('button');
        row.type = 'button';
        row.className = `model-option-row${isSelected ? ' is-selected' : ''}`;

        const metaParts: string[] = [];
        if (favs.has(id)) metaParts.push('Favorite');
        if (badges.length > 0) metaParts.push(badges.join(' · '));
        else if (info?.capabilitySource === 'fallback_catalog') metaParts.push('Fallback catalog');

        const infoDiv = document.createElement('div');
        infoDiv.className = 'model-option-info';
        const idSpan = document.createElement('span');
        idSpan.className = 'model-option-id';
        idSpan.textContent = id;
        infoDiv.appendChild(idSpan);
        if (metaParts.length > 0) {
          const subSpan = document.createElement('span');
          subSpan.className = 'model-option-sub';
          subSpan.textContent = metaParts.join(' · ');
          infoDiv.appendChild(subSpan);
        }
        row.appendChild(infoDiv);

        if (isSelected) {
          const chk = document.createElement('span');
          chk.style.color = 'var(--ax-primary)';
          chk.innerHTML = ICONS.check(14);
          row.appendChild(chk);
        }

        row.onclick = () => {
          if (controller.state.provider !== prov.id) {
            el.providerSelect.value = prov.id;
            el.keyInput.value = '';
            setKeyReveal(false);
            controller.setProvider(prov.id);
            const targetProv = prov.id;
            const startedGen = loadModelsGen + 1;
            void loadModels().then(() => {
              if (controller.state.provider !== targetProv || loadModelsGen !== startedGen) return;
              el.modelSelect.value = id;
              renderModelBadges();
              syncHeaderStatus();
            });
          } else {
            el.modelSelect.value = id;
            renderModelBadges();
            syncHeaderStatus();
          }
          setPopoverOpen(false);
        };
        group.appendChild(row);
      }
      if (baseIds.length > 12) {
        const more = document.createElement('div');
        more.style.cssText = 'font-size:10.5px;color:var(--ax-text-subtle);padding:2px 6px;';
        more.textContent = `+${baseIds.length - 12} more in model dropdown above`;
        group.appendChild(more);
      }
    }

    el.modelPopoverBody.appendChild(group);
  }
}

function renderSettingsProviders(): void {
  const { provider: activeProvider, providerStatus, hasApiKey, keyError } = controller.state;
  const activeMeta = providerMeta(activeProvider);
  const configuredCount = PROVIDERS.filter((p) => providerStatus[p.id]).length;

  el.settingsConfiguredCount.textContent = `${configuredCount}/${PROVIDERS.length} configured`;
  el.activeProviderName.textContent = activeMeta.name;
  el.activeProviderDot.style.background = hasApiKey ? 'var(--ax-success)' : 'var(--ax-warning)';
  el.activeProviderStatus.textContent = hasApiKey ? 'Connected' : 'Not set';
  el.activeProviderStatus.className = `provider-card-status ${hasApiKey ? 'is-connected' : 'is-missing'}`;
  el.activeProviderCard.classList.toggle('is-error-provider', Boolean(keyError));
  el.keyInput.placeholder = activeMeta.keyPlaceholder;

  el.otherProvidersList.innerHTML = '';
  for (const prov of PROVIDERS) {
    if (prov.id === activeProvider) continue;
    const connected = Boolean(providerStatus[prov.id]);
    const card = document.createElement('div');
    card.className = 'provider-card';
    const head = document.createElement('div');
    head.className = 'provider-card-head';

    const name = document.createElement('span');
    name.className = 'provider-card-name';
    name.innerHTML = `<span class="status-dot" style="background:${connected ? 'var(--ax-success)' : 'var(--ax-text-subtle)'}"></span><span>${prov.name}</span>`;
    head.appendChild(name);

    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:6px;';
    const status = document.createElement('span');
    status.className = `provider-card-status ${connected ? 'is-connected' : 'is-missing'}`;
    status.textContent = connected ? 'Connected' : 'Not set';
    right.appendChild(status);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-xs btn-ghost';
    btn.textContent = connected ? 'Manage' : 'Configure';
    btn.onclick = () => {
      el.providerSelect.value = prov.id;
      controller.setProvider(prov.id);
      setKeyReveal(false);
      el.keyInput.value = '';
      void loadModels();
      renderSettingsProviders();
      el.keyInput.focus();
    };
    right.appendChild(btn);
    head.appendChild(right);
    card.appendChild(head);
    el.otherProvidersList.appendChild(card);
  }
}

async function fetchSnapshotForBrowser(): Promise<void> {
  browserLoading = true;
  browserError = null;
  renderContextBrowser();
  try {
    const res = await app.callServerTool({
      name: 'btw_workspace_snapshot',
      arguments: {},
    });
    const sc = (res.structuredContent ?? {}) as { snapshot?: WorkspaceSnapshotData };
    if (sc.snapshot) {
      latestSnapshot = sc.snapshot;
    }
  } catch (err) {
    browserError = err instanceof Error ? err.message : 'Unable to fetch workspace snapshot.';
  } finally {
    browserLoading = false;
    if (isBrowserOpen) renderContextBrowser();
  }
}

function parseGitStatusPath(raw: string): string | null {
  const line = raw.replace(/\r$/, '');
  if (!line.trim()) return null;
  // Match porcelain short status ("M path", " M path", "?? path", "R  old -> new", "MM path")
  const statusMatch = line.match(/^([ MADRCUT?!]{1,2})\s+(.+)$/);
  if (statusMatch) {
    const code = statusMatch[1];
    if (code.includes('D')) return null; // Skip deleted files
    let filePart = statusMatch[2].trim();
    const renameIdx = filePart.lastIndexOf(' -> ');
    if (renameIdx >= 0) filePart = filePart.slice(renameIdx + 4).trim();
    if (filePart.startsWith('"') && filePart.endsWith('"') && filePart.length >= 2) {
      filePart = filePart.slice(1, -1);
    }
    if (!filePart || filePart.endsWith('/')) return null;
    return filePart;
  }
  const trimmed = line.trim();
  if (trimmed.endsWith('/')) return null;
  return trimmed;
}

function renderContextBrowser(): void {
  const items = controller.state.contextItems;
  const search = browserSearch.trim().toLowerCase();

  const snapshotFiles = new Set<string>();
  const modifiedFiles = new Set<string>();
  for (const raw of latestSnapshot?.modified_files ?? []) {
    const cleaned = parseGitStatusPath(raw);
    if (cleaned) {
      modifiedFiles.add(cleaned);
      snapshotFiles.add(cleaned);
    }
  }
  for (const raw of latestSnapshot?.top_level_entries ?? []) {
    const cleaned = raw.trim();
    if (cleaned && !cleaned.endsWith('/')) snapshotFiles.add(cleaned);
  }

  const isAttachedSelected = (item: ContextItem) => {
    if (pendingToggleMap.has(item.id)) return pendingToggleMap.get(item.id) === true;
    return item.selected === true;
  };

  let activeCount = 0;
  let projectedBytes = 0;
  for (const item of items) {
    if (isAttachedSelected(item)) {
      activeCount++;
      projectedBytes += approxBytes(item.content);
    }
  }
  const pendingCount =
    Array.from(pendingToggleMap.entries()).filter(([id, val]) => {
      const orig = items.find((i) => i.id === id);
      return orig ? (orig.selected === true) !== val : false;
    }).length + pendingFilePaths.size;

  const currentSelected = items.filter((i) => i.selected === true).length;
  el.browserStatusSub.textContent =
    pendingCount > 0 ? `${currentSelected} active · ${pendingCount} pending` : `${currentSelected} active`;

  const pct = Math.min(100, Math.round((projectedBytes / MAX_CONTEXT_BYTES) * 100));
  el.browserBudgetSummary.textContent =
    pendingFilePaths.size > 0
      ? `${formatBytes(projectedBytes)} + ${pendingFilePaths.size} file(s) after Done`
      : `${formatBytes(projectedBytes)} / ${formatBytes(MAX_CONTEXT_BYTES)} after Done`;
  el.browserBudgetPct.textContent = `${pct}% budget`;
  el.browserBudgetFill.style.width = `${pct}%`;
  el.browserBudgetFill.classList.toggle('is-warn', pct >= 70 && pct < 92);
  el.browserBudgetFill.classList.toggle('is-full', pct >= 92);

  el.browserError.textContent = browserError ?? '';
  el.browserError.classList.toggle('hidden', !browserError);
  el.browserRefreshSnap.disabled = browserLoading;

  document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
    const active = btn.dataset.filter === browserFilter;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  el.browserList.innerHTML = '';

  const matchesSearch = (text: string) => !search || text.toLowerCase().includes(search);

  // Group 1: Selected / Pending Attached items
  const attachedIncluded = items.filter((item) => {
    if (!matchesSearch(`${item.label} ${item.type}`)) return false;
    if (browserFilter === 'workspace' && item.type === 'manual') return false;
    if (browserFilter === 'modified') return false;
    return isAttachedSelected(item);
  });

  const attachedExcluded = items.filter((item) => {
    if (!matchesSearch(`${item.label} ${item.type}`)) return false;
    if (browserFilter === 'workspace' && item.type === 'manual') return false;
    if (browserFilter === 'modified') return false;
    return !isAttachedSelected(item);
  });

  // Group 2: Workspace entries from snapshot (safe excerpt on Done)
  const existingPaths = new Set(items.map((i) => i.sourcePath).filter(Boolean));
  const candidateFiles = Array.from(snapshotFiles)
    .filter((filePath) => !existingPaths.has(filePath))
    .filter((filePath) => matchesSearch(filePath))
    .filter((filePath) => {
      if (browserFilter === 'attached') return false;
      if (browserFilter === 'modified') return modifiedFiles.has(filePath);
      return true;
    })
    .sort((a, b) => Number(modifiedFiles.has(b)) - Number(modifiedFiles.has(a)) || a.localeCompare(b));

  const renderGroup = (title: string, rightNote: string, rows: HTMLElement[]) => {
    if (rows.length === 0) return;
    const sec = document.createElement('div');
    sec.style.cssText = 'display:flex;flex-direction:column;gap:5px;';
    const head = document.createElement('div');
    head.className = 'browser-section-head';
    head.innerHTML = `<span>${title}</span><span class="tabular" style="color:var(--ax-secondary);">${rightNote}</span>`;
    sec.appendChild(head);
    for (const r of rows) sec.appendChild(r);
    el.browserList.appendChild(sec);
  };

  const makeAttachedRow = (item: ContextItem) => {
    const selectedNow = isAttachedSelected(item);
    const isPending = pendingToggleMap.has(item.id) && (item.selected === true) !== selectedNow;
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `browser-row${isPending ? ' is-pending' : selectedNow ? ' is-selected' : ''}`;
    row.setAttribute('aria-pressed', String(selectedNow));

    const chk = document.createElement('span');
    chk.className = 'browser-check';
    chk.innerHTML = selectedNow ? ICONS.check(11) : '';
    row.appendChild(chk);

    const meta = document.createElement('div');
    meta.className = 'browser-row-meta';
    const t = document.createElement('span');
    t.className = 'browser-row-title';
    t.textContent = item.label;
    meta.appendChild(t);
    const s = document.createElement('span');
    s.className = 'browser-row-sub tabular';
    s.textContent = `${item.type} · ${formatBytes(approxBytes(item.content))}`;
    meta.appendChild(s);
    row.appendChild(meta);

    const stateTag = document.createElement('span');
    stateTag.className = 'browser-state-tag';
    stateTag.textContent = isPending ? (selectedNow ? 'Pending' : 'Removing') : selectedNow ? 'Included' : 'Excluded';
    row.appendChild(stateTag);

    row.onclick = () => {
      pendingToggleMap.set(item.id, !selectedNow);
      renderContextBrowser();
    };
    return row;
  };

  const makeWorkspaceFileRow = (filePath: string) => {
    const queued = pendingFilePaths.has(filePath);
    const isMod = modifiedFiles.has(filePath);
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `browser-row${queued ? ' is-pending' : ''}`;
    row.setAttribute('aria-pressed', String(queued));

    const chk = document.createElement('span');
    chk.className = 'browser-check';
    chk.innerHTML = queued ? ICONS.plus(11) : '';
    row.appendChild(chk);

    const meta = document.createElement('div');
    meta.className = 'browser-row-meta';
    const t = document.createElement('span');
    t.className = 'browser-row-title';
    t.textContent = filePath;
    meta.appendChild(t);
    const s = document.createElement('span');
    s.className = 'browser-row-sub';
    s.textContent = isMod ? 'Modified in git · safe excerpt' : 'Workspace entry · safe excerpt';
    meta.appendChild(s);
    row.appendChild(meta);

    const tag = document.createElement('span');
    tag.className = 'browser-state-tag';
    tag.textContent = queued ? 'Pending' : 'Add';
    row.appendChild(tag);

    row.onclick = () => {
      if (pendingFilePaths.has(filePath)) pendingFilePaths.delete(filePath);
      else pendingFilePaths.add(filePath);
      renderContextBrowser();
    };
    return row;
  };

  const includedRows = [
    ...attachedIncluded.map(makeAttachedRow),
    ...candidateFiles.filter((f) => pendingFilePaths.has(f)).map(makeWorkspaceFileRow),
  ];
  const unselectedRows = [
    ...attachedExcluded.map(makeAttachedRow),
    ...candidateFiles.filter((f) => !pendingFilePaths.has(f)).map(makeWorkspaceFileRow),
  ];

  renderGroup(
    'Selected (Included)',
    pendingCount > 0 ? `${pendingCount} pending` : `${activeCount} active`,
    includedRows
  );
  renderGroup('Available (Unselected)', `${unselectedRows.length}`, unselectedRows);

  if (includedRows.length === 0 && unselectedRows.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'text-align:center;color:var(--ax-text-muted);font-size:12px;padding:24px 8px;';
    empty.textContent = browserLoading
      ? 'Loading workspace metadata...'
      : 'No matching context sources. Try refreshing workspace files or pasting a manual snippet.';
    el.browserList.appendChild(empty);
  }
}

async function commitBrowserSelection(): Promise<void> {
  el.browserDoneBtn.disabled = true;
  browserError = null;
  try {
    // 1. Apply pending toggles to existing context items
    for (const [id, desired] of pendingToggleMap.entries()) {
      const item = controller.state.contextItems.find((i) => i.id === id);
      if (item && (item.selected === true) !== desired) {
        controller.toggleContextItem(id);
      }
    }

    // 2. Fetch queued safe file excerpts via btw_read_file_excerpt (preserving partial successes)
    const errors: string[] = [];
    const succeeded = new Set<string>();
    for (const filePath of pendingFilePaths) {
      try {
        const res = await app.callServerTool({
          name: 'btw_read_file_excerpt',
          arguments: { path: filePath, startLine: 1, endLine: 120 },
        });
        const sc = (res.structuredContent ?? {}) as { contextItem?: ContextItem; message?: string };
        if (res.isError || !sc.contextItem) {
          errors.push(`${filePath}: ${sc.message || 'cannot read excerpt'}`);
          continue;
        }
        controller.addContextItem({ ...sc.contextItem, selected: true });
        succeeded.add(filePath);
      } catch (err) {
        errors.push(`${filePath}: ${err instanceof Error ? err.message : 'failed'}`);
      }
    }

    pendingToggleMap.clear();
    for (const okPath of succeeded) {
      pendingFilePaths.delete(okPath);
    }

    if (errors.length > 0) {
      browserError = errors.join(' · ');
      renderContextBrowser();
      return;
    }

    pendingFilePaths.clear();
    setBrowserOpen(false);
    setContextExpanded(true);
  } finally {
    el.browserDoneBtn.disabled = false;
  }
}

async function loadModels(): Promise<void> {
  const gen = ++loadModelsGen;
  el.refreshModelsBtn.disabled = true;
  const activeProv = controller.state.provider;
  try {
    const res = await app.callServerTool({
      name: 'btw_list_models',
      arguments: { provider: activeProv },
    });
    if (gen !== loadModelsGen || controller.state.provider !== activeProv) {
      return;
    }
    const sc = (res.structuredContent ?? {}) as {
      chatModels?: string[];
      allModels?: string[];
      models?: ModelInfo[];
    };
    if (sc.chatModels?.length) {
      chatModels = sc.chatModels;
      providerModelsCache[activeProv] = sc.chatModels;
    }
    if (sc.allModels?.length) allModels = sc.allModels;
    if (sc.models?.length) {
      controller.setModelCatalog(activeProv, sc.models);
    }
    renderModelOptions();
  } catch {
    // Fallback list remains active
  } finally {
    if (gen === loadModelsGen) {
      el.refreshModelsBtn.disabled = false;
    }
  }
}

function buildErrorCard(turn: Turn, showRetry: boolean): HTMLElement {
  const card = document.createElement('article');
  card.className = 'error-card';
  card.setAttribute('role', 'alert');

  const head = document.createElement('div');
  head.className = 'error-card-head';
  const title = document.createElement('span');
  title.className = 'error-card-title';
  const statusSuffix = turn.errorHttpStatus ? ` (${turn.errorHttpStatus})` : '';
  title.innerHTML = `${ICONS.alertTriangle(14)}<span>Request failed${statusSuffix}</span>`;
  head.appendChild(title);

  if (turn.timestamp) {
    const ts = document.createElement('span');
    ts.className = 'msg-author-meta tabular';
    ts.style.color = 'var(--ax-error)';
    ts.textContent = formatTime(turn.timestamp);
    head.appendChild(ts);
  }
  card.appendChild(head);

  const desc = document.createElement('div');
  desc.className = 'error-card-desc';
  const cleanMsg = redactSecrets(turn.text.replace(/^Error:\s*/, ''));
  desc.textContent = cleanMsg;
  card.appendChild(desc);

  const strip = document.createElement('div');
  strip.className = 'error-code-strip';
  const codeText = document.createElement('span');
  codeText.textContent = `${turn.errorCode || 'request_error'}${turn.errorProvider ? ` · ${providerMeta(turn.errorProvider).name}` : ''}`;
  codeText.style.overflow = 'hidden';
  codeText.style.textOverflow = 'ellipsis';
  codeText.style.whiteSpace = 'nowrap';
  strip.appendChild(codeText);

  const badge = document.createElement('span');
  badge.className = 'error-code-badge';
  badge.textContent = turn.errorHttpStatus ? `HTTP ${turn.errorHttpStatus}` : 'Error';
  strip.appendChild(badge);
  card.appendChild(strip);

  const actions = document.createElement('div');
  actions.className = 'error-card-actions';

  if (showRetry) {
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn-primary btn-xs';
    retryBtn.innerHTML = `${ICONS.rotateCw(12)}<span>Retry request</span>`;
    retryBtn.onclick = () => void controller.retryLastRequest();
    actions.appendChild(retryBtn);
  }

  const copyErrBtn = document.createElement('button');
  copyErrBtn.type = 'button';
  copyErrBtn.className = 'btn-ghost btn-xs';
  copyErrBtn.innerHTML = `${ICONS.copy(12)}<span>Copy error log</span>`;
  copyErrBtn.onclick = async () => {
    const logPayload = redactSecrets(
      JSON.stringify(
        {
          code: turn.errorCode ?? 'request_error',
          httpStatus: turn.errorHttpStatus ?? null,
          provider: turn.errorProvider ?? controller.state.provider,
          message: cleanMsg,
        },
        null,
        2
      )
    );
    try {
      await navigator.clipboard.writeText(logPayload);
      copyErrBtn.innerHTML = `${ICONS.check(12)}<span>Copied</span>`;
      setTimeout(() => {
        copyErrBtn.innerHTML = `${ICONS.copy(12)}<span>Copy error log</span>`;
      }, 1200);
    } catch {
      // Clipboard unavailable
    }
  };
  actions.appendChild(copyErrBtn);

  const switchBtn = document.createElement('button');
  switchBtn.type = 'button';
  switchBtn.className = 'btn-ghost btn-xs';
  switchBtn.style.borderColor = 'transparent';
  switchBtn.textContent = 'Switch model';
  switchBtn.onclick = () => setPopoverOpen(true);
  actions.appendChild(switchBtn);

  card.appendChild(actions);
  return card;
}

function renderMessages(): void {
  const { history, canSendToMain, isSending, lastFailedRequest } = controller.state;
  if (history.length === 0 && !isSending) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = `
      <div class="empty-hero">
        <div class="empty-logo">${axiomMarkSvg(18)}</div>
        <div class="empty-title">Ready in Axiom workspace</div>
        <div class="empty-sub">Pick a provider and model to ask quick engineering subquestions. Nothing is added to your main chat history unless you promote it.</div>
      </div>
      <div class="suggestion-group-label">Suggested starting points</div>
      <div class="suggestion-list" id="suggestion-list"></div>
    `;
    const list = empty.querySelector('#suggestion-list') as HTMLDivElement;
    for (const s of SUGGESTED_PROMPTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'suggestion-card';
      btn.innerHTML = `
        <span class="suggestion-card-left">
          <span class="suggestion-card-icon">${s.icon()}</span>
          <span class="suggestion-card-text">${s.label}</span>
        </span>
        <span class="suggestion-card-arrow">${ICONS.arrowRight(13)}</span>
      `;
      btn.onclick = () => {
        controller.setMode(s.mode);
        el.promptInput.value = s.prompt;
        syncComposerUi();
        el.promptInput.focus();
      };
      list.appendChild(btn);
    }
    el.messages.innerHTML = '';
    el.messages.appendChild(empty);
    return;
  }

  el.messages.innerHTML = '';
  const lastTurnId = history[history.length - 1]?.id;

  for (const turn of history) {
    const msgWrap = document.createElement('div');
    msgWrap.className = `msg msg-${turn.role}`;

    const showRetry =
      turn.role === 'assistant' &&
      Boolean(turn.canRetry) &&
      turn.id === lastTurnId &&
      Boolean(lastFailedRequest) &&
      !isSending;

    // Cancelled turn (compact amber status card)
    if (turn.role === 'assistant' && turn.isCancelled) {
      const c = document.createElement('div');
      c.className = 'cancelled-card';
      c.innerHTML = `<span>Request cancelled.</span>`;
      if (turn.timestamp) {
        const ts = document.createElement('span');
        ts.className = 'msg-author-meta tabular';
        ts.textContent = formatTime(turn.timestamp);
        c.appendChild(ts);
      }
      msgWrap.appendChild(c);
      el.messages.appendChild(msgWrap);
      continue;
    }

    // Error turn (never rendered simultaneously with active loading state for the same request)
    if (turn.role === 'assistant' && turn.isError) {
      // If a brand-new retry is actively sending, dim/preserve older failed card cleanly without contradictory active label
      msgWrap.appendChild(buildErrorCard(turn, showRetry));
      el.messages.appendChild(msgWrap);
      continue;
    }

    // Standard message header
    const head = document.createElement('div');
    head.className = 'msg-head';
    const author = document.createElement('span');
    author.className = 'msg-author';

    const avatar = document.createElement('span');
    avatar.className = 'msg-avatar';
    if (turn.role === 'assistant') {
      avatar.innerHTML = axiomMarkSvg(11);
    } else {
      avatar.textContent = 'U';
    }
    author.appendChild(avatar);

    const name = document.createElement('span');
    name.className = 'msg-author-name';
    name.textContent = turn.role === 'assistant' ? 'Axiom' : 'You';
    author.appendChild(name);

    if (turn.role === 'assistant' && turn.model) {
      const modelMeta = document.createElement('span');
      modelMeta.className = 'msg-author-meta';
      modelMeta.textContent = shortModelName(turn.model);
      author.appendChild(modelMeta);
    }
    head.appendChild(author);

    const rightMeta = document.createElement('span');
    rightMeta.className = 'msg-author-meta tabular';
    const metaBits: string[] = [];
    if (turn.timestamp) metaBits.push(formatTime(turn.timestamp));
    if (turn.latencyMs !== undefined) metaBits.push(`${turn.latencyMs}ms`);
    if (turn.usage?.totalTokens !== undefined) metaBits.push(`${turn.usage.totalTokens} tok`);
    rightMeta.textContent = metaBits.join(' · ');
    head.appendChild(rightMeta);
    msgWrap.appendChild(head);

    const card = document.createElement('div');
    card.className = turn.role === 'user' ? 'msg-user-card' : 'msg-assistant-card';

    const body = document.createElement('div');
    body.className = 'msg-body';
    body.innerHTML = renderSafeMarkdown(turn.text);

    // Upgrade <pre> blocks with clean header bar + independent horizontal scrolling
    if (turn.role === 'assistant') {
      const pres = Array.from(body.querySelectorAll('pre'));
      for (const pre of pres) {
        const codeEl = pre.querySelector('code');
        const codeText = codeEl?.textContent ?? pre.textContent ?? '';
        const block = document.createElement('div');
        block.className = 'code-block';

        const header = document.createElement('div');
        header.className = 'code-block-header';
        const lang = document.createElement('span');
        lang.textContent = 'code';
        header.appendChild(lang);

        const copyCodeBtn = document.createElement('button');
        copyCodeBtn.type = 'button';
        copyCodeBtn.className = 'code-copy-btn';
        copyCodeBtn.innerHTML = `${ICONS.copy(11)}<span>Copy code</span>`;
        copyCodeBtn.onclick = async () => {
          try {
            await navigator.clipboard.writeText(codeText);
            copyCodeBtn.innerHTML = `${ICONS.check(11)}<span>Copied</span>`;
            setTimeout(() => {
              copyCodeBtn.innerHTML = `${ICONS.copy(11)}<span>Copy code</span>`;
            }, 1200);
          } catch {
            // Clipboard unavailable
          }
        };
        header.appendChild(copyCodeBtn);

        pre.parentNode?.insertBefore(block, pre);
        block.appendChild(header);
        block.appendChild(pre);
      }
    }

    card.appendChild(body);
    msgWrap.appendChild(card);

    const showPromote = turn.role === 'assistant' && canSendToMain && turn.promotionStatus !== undefined;
    const showCopy = turn.role === 'assistant' && turn.text.trim().length > 0;

    if (showPromote || showRetry || showCopy) {
      const actions = document.createElement('div');
      actions.className = 'msg-actions';

      if (showCopy) {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'btn-ghost btn-xs';
        copyBtn.innerHTML = `${ICONS.copy(11)}<span>Copy</span>`;
        copyBtn.onclick = async () => {
          try {
            await navigator.clipboard.writeText(turn.text);
            copyBtn.innerHTML = `${ICONS.check(11)}<span>Copied</span>`;
            setTimeout(() => {
              copyBtn.innerHTML = `${ICONS.copy(11)}<span>Copy</span>`;
            }, 1200);
          } catch {
            // Clipboard unavailable
          }
        };
        actions.appendChild(copyBtn);
      }

      if (showPromote) {
        if (turn.promotionStatus === 'failed' && turn.promotionError) {
          const errSpan = document.createElement('span');
          errSpan.className = 'msg-error-note';
          errSpan.textContent = turn.promotionError;
          actions.appendChild(errSpan);
        }

        const promoteBtn = document.createElement('button');
        promoteBtn.type = 'button';
        promoteBtn.className = 'btn-ghost btn-xs';
        if (turn.promotionStatus === 'sending') {
          promoteBtn.disabled = true;
          promoteBtn.textContent = 'Sending...';
        } else if (turn.promotionStatus === 'sent') {
          promoteBtn.disabled = true;
          promoteBtn.innerHTML = `${ICONS.check(11)}<span>Sent</span>`;
        } else if (turn.promotionStatus === 'failed') {
          promoteBtn.textContent = 'Retry send';
        } else {
          promoteBtn.innerHTML = `${ICONS.arrowUpRight(11)}<span>Send to main chat</span>`;
        }
        promoteBtn.onclick = () => void controller.promoteTurn(turn.id);
        actions.appendChild(promoteBtn);
      }

      msgWrap.appendChild(actions);
    }

    el.messages.appendChild(msgWrap);
  }

  // Loading Skeleton (only when actively sending)
  if (isSending) {
    const loadingCard = document.createElement('div');
    loadingCard.className = 'loading-card msg-loading';
    loadingCard.setAttribute('role', 'status');
    loadingCard.setAttribute('aria-live', 'polite');
    const loadingHead = document.createElement('div');
    loadingHead.className = 'loading-head';
    const loadingLeft = document.createElement('span');
    loadingLeft.className = 'loading-head-left';
    const spinSpan = document.createElement('span');
    spinSpan.className = 'ax-spin';
    spinSpan.style.display = 'inline-flex';
    spinSpan.innerHTML = ICONS.rotateCw(12);
    const thinkingSpan = document.createElement('span');
    thinkingSpan.textContent = `Thinking (${shortModelName(el.modelSelect.value || controller.state.provider)})...`;
    loadingLeft.appendChild(spinSpan);
    loadingLeft.appendChild(thinkingSpan);
    const escHint = document.createElement('span');
    escHint.style.cssText = 'font-family:var(--ax-font-mono);font-size:10.5px;color:var(--ax-text-subtle);';
    escHint.textContent = 'Esc to stop';
    loadingHead.appendChild(loadingLeft);
    loadingHead.appendChild(escHint);
    const skel = document.createElement('div');
    skel.className = 'skeleton-lines';
    skel.setAttribute('aria-hidden', 'true');
    skel.innerHTML = '<div class="skeleton-bar w-90"></div><div class="skeleton-bar w-70"></div><div class="skeleton-bar w-45"></div>';
    loadingCard.appendChild(loadingHead);
    loadingCard.appendChild(skel);
    el.messages.appendChild(loadingCard);
  }

  el.messages.scrollTop = el.messages.scrollHeight;
}

function updateKeyUi(): void {
  const { hasApiKey, keyError, provider } = controller.state;
  const meta = providerMeta(provider);
  el.keyInput.placeholder = meta.keyPlaceholder;
  el.keyToggle.classList.toggle('btn-warn', !hasApiKey || Boolean(keyError));
  el.keyToggle.title = hasApiKey ? 'Settings (key configured)' : 'Settings (API key required)';
  el.keyToggle.setAttribute('aria-label', el.keyToggle.title);

  // Auto-open settings once AFTER host tool-result reports missing key (or on explicit config error),
  // never before host initializes and never hijack the popover/workspace when user switches providers.
  if (keyError && !isSettingsOpen && !isBrowserOpen && !settingsDismissed) {
    setSettingsOpen(true);
  } else if (
    hasReceivedToolResult &&
    !hasAutoOpenedSettings &&
    !hasApiKey &&
    !settingsDismissed &&
    !isSettingsOpen &&
    !isBrowserOpen &&
    !isPopoverOpen
  ) {
    hasAutoOpenedSettings = true;
    setSettingsOpen(true);
  }
  el.keyError.textContent = keyError ?? '';
  el.keyError.classList.toggle('hidden', !keyError);
  if (isSettingsOpen) {
    renderSettingsProviders();
  }
}

async function sendQuestion(overrideText?: string): Promise<void> {
  const question = (overrideText ?? el.promptInput.value).trim();
  if (!question || controller.state.isSending) return;

  if (!overrideText) el.promptInput.value = '';
  const outcome = await controller.sendQuestion({
    question,
    model: el.modelSelect.value || undefined,
  });
  if (!overrideText && outcome.restorePrompt && !el.promptInput.value.trim()) {
    el.promptInput.value = outcome.restorePrompt;
  }
  syncComposerUi();
  el.promptInput.focus();
}

// Event bindings
el.contextToggle.onclick = () => setContextExpanded(!isContextExpanded);
el.browseContextBtn.onclick = () => setBrowserOpen(true);
el.browserBackBtn.onclick = () => setBrowserOpen(false);
el.browserDoneBtn.onclick = () => void commitBrowserSelection();
el.browserRefreshSnap.onclick = () => void fetchSnapshotForBrowser();
el.browserSearchInput.addEventListener('input', () => {
  browserSearch = el.browserSearchInput.value;
  renderContextBrowser();
});
document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
  btn.onclick = () => {
    browserFilter = (btn.dataset.filter as typeof browserFilter) || 'all';
    renderContextBrowser();
  };
});

el.clearContextBtn.onclick = () => {
  el.contextBox.value = '';
  for (const item of [...controller.state.contextItems]) {
    controller.removeContextItem(item.id);
  }
};

el.modelChipBtn.onclick = () => setPopoverOpen(!isPopoverOpen);
el.modelPopoverBackdrop.onclick = () => setPopoverOpen(false);
el.popoverSettingsBtn.onclick = () => setSettingsOpen(true);

el.keyToggle.onclick = () => {
  if (isSettingsOpen) {
    settingsDismissed = true;
    setSettingsOpen(false);
  } else {
    setSettingsOpen(true);
  }
};
el.settingsBackBtn.onclick = () => {
  settingsDismissed = true;
  setSettingsOpen(false);
};
el.unavailableAction.onclick = () => setSettingsOpen(true);

el.keyRevealBtn.onclick = () => setKeyReveal(!isKeyRevealed);

el.keySave.onclick = async () => {
  el.keySave.disabled = true;
  try {
    const saved = await controller.saveApiKey(el.keyInput.value);
    if (saved) {
      el.keyInput.value = '';
      setKeyReveal(false);
      hasAutoOpenedSettings = true;
      settingsDismissed = true;
      setSettingsOpen(false);
    }
  } finally {
    el.keySave.disabled = false;
  }
};

el.settingsResetHistory.onclick = () => {
  controller.clearSession();
  setSettingsOpen(false);
};

document.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((btn) => {
  btn.onclick = () => {
    const choice = btn.dataset.themeChoice as 'dark' | 'light' | 'host';
    applyThemeChoice(choice);
  };
});

el.contextBox.addEventListener('input', () => {
  controller.setManualContext(el.contextBox.value);
});

el.snapshotBtn.onclick = async () => {
  el.snapshotBtn.disabled = true;
  try {
    const res = await app.callServerTool({
      name: 'btw_workspace_snapshot',
      arguments: {},
    });
    const sc = (res.structuredContent ?? {}) as { snapshot?: WorkspaceSnapshotData };
    if (sc.snapshot) {
      latestSnapshot = sc.snapshot;
      const text = JSON.stringify(sc.snapshot, null, 2);
      controller.addContextItem({
        id: 'workspace_snapshot',
        type: 'workspace_snapshot',
        label: 'Workspace snapshot',
        content: text,
        selected: true,
      });
      setContextExpanded(true);
    }
  } finally {
    el.snapshotBtn.disabled = false;
  }
};

el.clearBtn.onclick = () => {
  controller.clearSession();
};

el.minBtn.onclick = () => {
  isMinimized = !isMinimized;
  el.contextBar.classList.toggle('hidden', isMinimized);
  el.messages.classList.toggle('hidden', isMinimized);
  el.composer.classList.toggle('hidden', isMinimized);
  if (isMinimized) {
    setContextExpanded(false);
    setPopoverOpen(false);
    setSettingsOpen(false);
    setBrowserOpen(false);
  }
  el.minBtn.innerHTML = isMinimized ? ICONS.maximize(12) : ICONS.minimize(13);
  el.minBtn.title = isMinimized ? 'Restore' : 'Minimize';
};

el.closeBtn.onclick = () => {
  controller.clearSession();
  el.shell.classList.add('hidden');
  el.closedScreen.classList.remove('hidden');
  try {
    window.close();
  } catch {
    // Host iframe controls tab closing
  }
};

el.reopenBtn.onclick = () => {
  el.closedScreen.classList.add('hidden');
  el.shell.classList.remove('hidden');
  isMinimized = false;
  el.contextBar.classList.remove('hidden');
  el.messages.classList.remove('hidden');
  el.composer.classList.remove('hidden');
  el.minBtn.innerHTML = ICONS.minimize(13);
  renderMessages();
};

el.providerSelect.onchange = () => {
  const next = el.providerSelect.value as ProviderId;
  el.keyInput.value = '';
  setKeyReveal(false);
  controller.setProvider(next);
  void loadModels();
};

el.modeSelect.onchange = () => {
  controller.setMode(el.modeSelect.value as PromptPreset);
};
el.settingsModeSelect.onchange = () => {
  controller.setMode(el.settingsModeSelect.value as PromptPreset);
};

el.lengthSelect.onchange = () => {
  controller.setLength(el.lengthSelect.value as AnswerLength);
};
el.settingsLengthSelect.onchange = () => {
  controller.setLength(el.settingsLengthSelect.value as AnswerLength);
};

el.modelSelect.onchange = () => {
  renderModelBadges();
  syncHeaderStatus();
};

el.favModelBtn.onclick = () => {
  if (el.modelSelect.value) {
    controller.toggleFavoriteModel(controller.state.provider, el.modelSelect.value);
    renderModelOptions();
  }
};

el.refreshModelsBtn.onclick = () => void loadModels();
el.showAllModels.onchange = () => renderModelOptions();

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (controller.state.isSending) {
      void controller.cancelActiveRequest();
    } else if (isPopoverOpen) {
      setPopoverOpen(false);
      el.modelChipBtn.focus();
    } else if (isBrowserOpen) {
      pendingToggleMap.clear();
      pendingFilePaths.clear();
      setBrowserOpen(false);
    } else if (isSettingsOpen) {
      settingsDismissed = true;
      setSettingsOpen(false);
      el.keyToggle.focus();
    } else if (isContextExpanded) {
      setContextExpanded(false);
      el.contextToggle.focus();
    }
  }
});

el.cancelBtn.onclick = () => void controller.cancelActiveRequest();
el.composerRetryBtn.onclick = () => void controller.retryLastRequest();
el.sendBtn.onclick = () => void sendQuestion();
el.promptInput.addEventListener('input', () => syncComposerUi());
el.promptInput.addEventListener('focus', () => {
  isPromptFocused = true;
  syncComposerUi();
});
el.promptInput.addEventListener('blur', () => {
  isPromptFocused = false;
  syncComposerUi();
});
el.promptInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    void sendQuestion();
  }
});

// Register handlers BEFORE connect()
app.ontoolinput = ({ arguments: args }) => {
  const a = (args ?? {}) as { context?: string; question?: string };
  if (a.context) {
    el.contextBox.value = a.context;
    controller.setManualContext(a.context);
    setContextExpanded(true);
  }
  if (a.question) {
    el.promptInput.value = a.question;
    syncComposerUi();
  }
};

app.ontoolresult = (result) => {
  const sc = (result.structuredContent ?? {}) as {
    context?: string;
    question?: string;
    hasApiKey?: boolean;
    providerStatus?: Record<ProviderId, boolean>;
    configError?: string;
  };
  if (sc.providerStatus) {
    controller.state.providerStatus = sc.providerStatus;
  }
  if (typeof sc.configError === 'string' && sc.configError) {
    controller.state.keyError = sc.configError;
  } else {
    controller.state.keyError = null;
  }
  if (typeof sc.hasApiKey === 'boolean') {
    controller.state.hasApiKey = sc.hasApiKey;
  }
  hasReceivedToolResult = true;
  updateKeyUi();
  syncHeaderStatus();
  if (sc.context) {
    el.contextBox.value = sc.context;
    controller.setManualContext(sc.context);
    setContextExpanded(true);
  }
  if (sc.question && controller.state.history.length === 0) {
    void sendQuestion(sc.question);
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) {
    hostTheme = ctx.theme === 'light' ? 'light' : 'dark';
    applyDocumentTheme(ctx.theme);
    if (themePreference === 'host') applyThemeChoice('host');
  }
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function init() {
  initStaticIconsAndOptions();
  applyThemeChoice('dark');
  renderModelOptions();
  syncAllUi();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) {
    hostTheme = ctx.theme === 'light' ? 'light' : 'dark';
    applyDocumentTheme(ctx.theme);
  }
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  const caps = app.getHostCapabilities();
  controller.state.canSendToMain = Boolean(caps?.message);
  syncAllUi();
  void loadModels();
}

void init();
