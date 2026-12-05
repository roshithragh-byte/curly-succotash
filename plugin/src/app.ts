import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

type Turn = { role: 'user' | 'assistant'; text: string };

const DEFAULT_CHAT_MODELS = [
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3.5-bolt-e4b',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'google/gemma-3-12b-it',
  'google/gemma-3-4b-it',
  'mistralai/mistral-large-4-1t-a52b',
  'moonshotai/kimi-k3.1-pro',
  'minimaxai/minimax-m3.1-flash',
  'z-ai/glm-5.3-flash',
  'stepfun-ai/step-5-preview',
  'bigcode/starcoder2-15b',
  'poolside/laguna-xs-2.1',
  'thinkingmachines/inkling-2-small',
  'nvidia/cosmos-reason2-8b',
];

const app = new App({ name: 'BTW Side-Chat', version: '1.2.0' }, {});

const history: Turn[] = [];
let hasApiKey = false;
let isSending = false;
let canSendToMain = false;
let isMinimized = false;
let chatModels: string[] = [...DEFAULT_CHAT_MODELS];
let allModels: string[] = [...DEFAULT_CHAT_MODELS];

const el = {
  shell: document.getElementById('shell') as HTMLDivElement,
  closedScreen: document.getElementById('closed-screen') as HTMLDivElement,
  reopenBtn: document.getElementById('reopen-btn') as HTMLButtonElement,
  contextBox: document.getElementById('context-box') as HTMLTextAreaElement,
  contextToggle: document.getElementById('context-toggle') as HTMLButtonElement,
  contextWrap: document.getElementById('context-wrap') as HTMLDivElement,
  keyPanel: document.getElementById('key-panel') as HTMLDivElement,
  keyInput: document.getElementById('key-input') as HTMLInputElement,
  keySave: document.getElementById('key-save') as HTMLButtonElement,
  keyToggle: document.getElementById('key-toggle') as HTMLButtonElement,
  snapshotBtn: document.getElementById('snapshot-btn') as HTMLButtonElement,
  clearBtn: document.getElementById('clear-btn') as HTMLButtonElement,
  minBtn: document.getElementById('min-btn') as HTMLButtonElement,
  closeBtn: document.getElementById('close-btn') as HTMLButtonElement,
  messages: document.getElementById('messages') as HTMLDivElement,
  composer: document.getElementById('composer') as HTMLDivElement,
  promptInput: document.getElementById('prompt-input') as HTMLTextAreaElement,
  modelSelect: document.getElementById('model-select') as HTMLSelectElement,
  refreshModelsBtn: document.getElementById('refresh-models') as HTMLButtonElement,
  showAllModels: document.getElementById('show-all-models') as HTMLInputElement,
  sendBtn: document.getElementById('send-btn') as HTMLButtonElement,
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatText(text: string): string {
  const escaped = escapeHtml(text);
  return escaped
    .replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');
}

function renderModelOptions(): void {
  const previous = el.modelSelect.value;
  const list = el.showAllModels.checked && allModels.length > 0 ? allModels : chatModels;
  el.modelSelect.innerHTML = '';

  for (const id of list) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = id;
    el.modelSelect.appendChild(opt);
  }

  if (previous && list.includes(previous)) {
    el.modelSelect.value = previous;
  } else if (list.includes('nvidia/nemotron-3.5-lightning-30b-a3b')) {
    el.modelSelect.value = 'nvidia/nemotron-3.5-lightning-30b-a3b';
  }
}

async function loadModels(): Promise<void> {
  el.refreshModelsBtn.disabled = true;
  try {
    const res = await app.callServerTool({
      name: 'btw_list_models',
      arguments: {},
    });
    const sc = (res.structuredContent ?? {}) as {
      chatModels?: string[];
      allModels?: string[];
    };
    if (sc.chatModels?.length) chatModels = sc.chatModels;
    if (sc.allModels?.length) allModels = sc.allModels;
    renderModelOptions();
  } catch {
    // Fallback list is already populated in renderModelOptions()
  } finally {
    el.refreshModelsBtn.disabled = false;
  }
}

function renderMessages(): void {
  if (history.length === 0) {
    el.messages.innerHTML = `
      <div class="empty-state">
        <div class="empty-title">Ephemeral Side-Chat (NVIDIA NIM)</div>
        <div class="empty-sub">Pick any free NVIDIA endpoint below and ask quick subquestions. Nothing is added to your main chat history.</div>
      </div>`;
    return;
  }

  el.messages.innerHTML = '';
  for (const turn of history) {
    const bubble = document.createElement('div');
    bubble.className = `msg msg-${turn.role}`;

    const body = document.createElement('div');
    body.className = 'msg-body';
    body.innerHTML = formatText(turn.text);
    bubble.appendChild(body);

    if (turn.role === 'assistant' && canSendToMain) {
      const actions = document.createElement('div');
      actions.className = 'msg-actions';
      const promoteBtn = document.createElement('button');
      promoteBtn.className = 'btn-ghost btn-xs';
      promoteBtn.textContent = 'Send to main chat';
      promoteBtn.onclick = async () => {
        promoteBtn.disabled = true;
        promoteBtn.textContent = 'Sent';
        try {
          await app.sendMessage({
            role: 'user',
            content: [{ type: 'text', text: `[From /btw side-chat]\n${turn.text}` }],
          });
        } catch {
          promoteBtn.disabled = false;
          promoteBtn.textContent = 'Send to main chat';
        }
      };
      actions.appendChild(promoteBtn);
      bubble.appendChild(actions);
    }

    el.messages.appendChild(bubble);
  }
  el.messages.scrollTop = el.messages.scrollHeight;
}

function updateKeyUi(): void {
  el.keyToggle.textContent = hasApiKey ? 'Key ✓' : 'Set Key';
  el.keyToggle.classList.toggle('btn-warn', !hasApiKey);
  if (!hasApiKey) {
    el.keyPanel.classList.remove('hidden');
  }
}

async function sendQuestion(overrideText?: string): Promise<void> {
  const question = (overrideText ?? el.promptInput.value).trim();
  if (!question || isSending) return;

  isSending = true;
  el.sendBtn.disabled = true;
  if (!overrideText) el.promptInput.value = '';

  const priorHistory = [...history];
  history.push({ role: 'user', text: question });
  renderMessages();

  const loadingEl = document.createElement('div');
  loadingEl.className = 'msg msg-assistant msg-loading';
  loadingEl.textContent = `Thinking (${el.modelSelect.value || 'NVIDIA NIM'})...`;
  el.messages.appendChild(loadingEl);
  el.messages.scrollTop = el.messages.scrollHeight;

  try {
    const result = await app.callServerTool({
      name: 'btw_ask',
      arguments: {
        question,
        context: el.contextBox.value.trim() || undefined,
        model: el.modelSelect.value || undefined,
        history: priorHistory,
      },
    });

    loadingEl.remove();
    const sc = (result.structuredContent ?? {}) as {
      answer?: string;
      message?: string;
      error?: string;
    };

    const contentText = Array.isArray(result.content)
      ? result.content
          .map((c: { type?: string; text?: string }) => (c?.type === 'text' ? c.text ?? '' : ''))
          .join(' ')
          .trim()
      : '';

    if (result.isError) {
      const errText = sc.message || contentText || `Tool error (${JSON.stringify(result)})`;
      if (sc.error === 'missing_api_key' || errText.includes('NVIDIA_API_KEY')) {
        hasApiKey = false;
        updateKeyUi();
      }
      history.push({
        role: 'assistant',
        text: `Error: ${errText}`,
      });
    } else {
      history.push({
        role: 'assistant',
        text: sc.answer || contentText || '(Empty response)',
      });
    }
  } catch (err) {
    loadingEl.remove();
    const msg = err instanceof Error ? err.message : String(err);
    history.push({ role: 'assistant', text: `Error: ${msg}` });
  } finally {
    isSending = false;
    el.sendBtn.disabled = false;
    renderMessages();
    el.promptInput.focus();
  }
}

el.contextToggle.onclick = () => {
  el.contextWrap.classList.toggle('hidden');
};

el.keyToggle.onclick = () => {
  el.keyPanel.classList.toggle('hidden');
};

el.keySave.onclick = async () => {
  const key = el.keyInput.value.trim();
  if (!key) return;
  el.keySave.disabled = true;
  try {
    await app.callServerTool({
      name: 'btw_set_key',
      arguments: { apiKey: key },
    });
    hasApiKey = true;
    el.keyInput.value = '';
    el.keyPanel.classList.add('hidden');
    updateKeyUi();
  } finally {
    el.keySave.disabled = false;
  }
};

el.snapshotBtn.onclick = async () => {
  el.snapshotBtn.disabled = true;
  try {
    const res = await app.callServerTool({
      name: 'btw_workspace_snapshot',
      arguments: {},
    });
    const sc = (res.structuredContent ?? {}) as { snapshot?: unknown };
    if (sc.snapshot) {
      const text = JSON.stringify(sc.snapshot, null, 2);
      el.contextBox.value = el.contextBox.value.trim()
        ? `${el.contextBox.value.trim()}\n\nWorkspace snapshot:\n${text}`
        : `Workspace snapshot:\n${text}`;
      el.contextWrap.classList.remove('hidden');
    }
  } finally {
    el.snapshotBtn.disabled = false;
  }
};

el.clearBtn.onclick = () => {
  history.length = 0;
  renderMessages();
};

el.minBtn.onclick = () => {
  isMinimized = !isMinimized;
  el.messages.classList.toggle('hidden', isMinimized);
  el.composer.classList.toggle('hidden', isMinimized);
  if (isMinimized) {
    el.contextWrap.classList.add('hidden');
    el.keyPanel.classList.add('hidden');
  }
  el.minBtn.textContent = isMinimized ? '□' : '—';
  el.minBtn.title = isMinimized ? 'Restore' : 'Minimize';
};

el.closeBtn.onclick = () => {
  history.length = 0;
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
  el.messages.classList.remove('hidden');
  el.composer.classList.remove('hidden');
  el.minBtn.textContent = '—';
  renderMessages();
};

el.refreshModelsBtn.onclick = () => void loadModels();
el.showAllModels.onchange = () => renderModelOptions();

el.sendBtn.onclick = () => void sendQuestion();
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
    el.contextWrap.classList.remove('hidden');
  }
  if (a.question) {
    el.promptInput.value = a.question;
  }
};

app.ontoolresult = (result) => {
  const sc = (result.structuredContent ?? {}) as {
    context?: string;
    question?: string;
    hasApiKey?: boolean;
  };
  if (typeof sc.hasApiKey === 'boolean') {
    hasApiKey = sc.hasApiKey;
    updateKeyUi();
  }
  if (sc.context) {
    el.contextBox.value = sc.context;
    el.contextWrap.classList.remove('hidden');
  }
  if (sc.question && history.length === 0) {
    void sendQuestion(sc.question);
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function init() {
  renderModelOptions();
  renderMessages();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  const caps = app.getHostCapabilities();
  canSendToMain = Boolean(caps?.message);
  renderMessages();
  void loadModels();
}

void init();
