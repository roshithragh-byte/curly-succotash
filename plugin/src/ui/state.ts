import { MAX_HISTORY_TURNS } from '../config/limits.ts';
import type { ProviderId } from '../config/policy.ts';
import { assembleContextBudget } from '../context/budget.ts';
import type { BudgetedContextResult, ContextItem } from '../context/types.ts';
import type { ModelInfo } from '../providers/types.ts';

export { MAX_HISTORY_TURNS };
export type { ModelInfo, ProviderId };

export type PromptPreset =
  | 'quick'
  | 'explain'
  | 'debug'
  | 'review'
  | 'compare'
  | 'research'
  | 'workspace';

export type AnswerLength = 'concise' | 'standard' | 'detailed';

export const PROMPT_PRESETS: ReadonlyArray<{ id: PromptPreset; label: string }> = [
  { id: 'quick', label: 'Quick' },
  { id: 'explain', label: 'Explain' },
  { id: 'debug', label: 'Debug' },
  { id: 'review', label: 'Review' },
  { id: 'compare', label: 'Compare' },
  { id: 'research', label: 'Research' },
  { id: 'workspace', label: 'Workspace' },
];

export const ANSWER_LENGTHS: ReadonlyArray<{ id: AnswerLength; label: string }> = [
  { id: 'concise', label: 'Concise' },
  { id: 'standard', label: 'Standard' },
  { id: 'detailed', label: 'Detailed' },
];

export type PromotionStatus = 'idle' | 'sending' | 'sent' | 'failed';
export type RequestStatus = 'idle' | 'pending' | 'completed' | 'cancelled' | 'timeout' | 'error';

export interface Turn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  promotionStatus?: PromotionStatus;
  promotionError?: string;
  canRetry?: boolean;
  isError?: boolean;
  isCancelled?: boolean;
  errorCode?: string;
  errorHttpStatus?: number;
  errorProvider?: ProviderId;
  timestamp?: number;
  model?: string;
  provider?: ProviderId;
  latencyMs?: number;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
}

export interface ToolCallResult {
  isError?: boolean;
  content?: Array<{ type?: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
}

export interface UiHostBridge {
  callServerTool(params: {
    name: string;
    arguments: Record<string, unknown>;
  }): Promise<ToolCallResult>;
  sendMessage(params: {
    role: 'user';
    content: Array<{ type: 'text'; text: string }>;
  }): Promise<unknown>;
}

export interface UiState {
  history: Turn[];
  contextItems: ContextItem[];
  provider: ProviderId;
  mode: PromptPreset;
  length: AnswerLength;
  providerStatus: Record<ProviderId, boolean>;
  modelCatalog: Record<ProviderId, ModelInfo[]>;
  recentModels: Record<ProviderId, string[]>;
  favoriteModels: Record<ProviderId, string[]>;
  hasApiKey: boolean;
  keyError: string | null;
  isSending: boolean;
  isCancelling: boolean;
  activeRequestId: string | null;
  requestStatus: RequestStatus;
  lastFailedRequest: { question: string; model?: string; provider?: ProviderId } | null;
  canSendToMain: boolean;
}

function nextId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const PROVIDER_DISCLOSURE_META: Readonly<
  Record<ProviderId, { name: string; host: string }>
> = {
  nvidia: { name: 'NVIDIA NIM', host: 'integrate.api.nvidia.com' },
  openrouter: { name: 'OpenRouter', host: 'openrouter.ai' },
  huggingface: { name: 'Hugging Face', host: 'router.huggingface.co' },
};

export function formatExternalTransmissionNotice(
  provider: ProviderId,
  redactedCount: number
): string {
  const meta = PROVIDER_DISCLOSURE_META[provider] ?? PROVIDER_DISCLOSURE_META.nvidia;
  const matchWord = redactedCount === 1 ? 'match' : 'matches';
  return (
    `External request: selected context, your question, and recent side-chat history are sent over HTTPS to ${meta.name} (${meta.host}). ` +
    `Best-effort pattern-based redaction applied (${redactedCount} ${matchWord}); some secret formats may not be detected. ` +
    `Review the redacted preview before sending. Retention, logging, and training are governed by the provider's policies, not Axiom's local storage.`
  );
}

export function createBtwUiController(
  host: UiHostBridge,
  onChange: () => void = () => {}
) {
  const state: UiState = {
    history: [],
    contextItems: [],
    provider: 'nvidia',
    mode: 'quick',
    length: 'concise',
    providerStatus: {
      nvidia: false,
      openrouter: false,
      huggingface: false,
    },
    modelCatalog: {
      nvidia: [],
      openrouter: [],
      huggingface: [],
    },
    recentModels: {
      nvidia: [],
      openrouter: [],
      huggingface: [],
    },
    favoriteModels: {
      nvidia: [],
      openrouter: [],
      huggingface: [],
    },
    hasApiKey: false,
    keyError: null,
    isSending: false,
    isCancelling: false,
    activeRequestId: null,
    requestStatus: 'idle',
    lastFailedRequest: null,
    canSendToMain: false,
  };

  function pushTurn(turn: Turn): void {
    state.history.push(turn);
    if (state.history.length > MAX_HISTORY_TURNS) {
      state.history.splice(0, state.history.length - MAX_HISTORY_TURNS);
    }
  }

  async function sendQuestion(params: {
    question: string;
    context?: string;
    model?: string;
    provider?: ProviderId;
  }): Promise<{ ok: boolean; restorePrompt?: string }> {
    const question = params.question.trim();
    if (!question || state.isSending) return { ok: false };

    const activeProvider = params.provider ?? state.provider;
    const requestId = nextId('req');
    const priorHistory = state.history
      .slice(-MAX_HISTORY_TURNS)
      .map((t) => ({ role: t.role, text: t.text }));

    state.isSending = true;
    state.isCancelling = false;
    state.activeRequestId = requestId;
    state.requestStatus = 'pending';
    state.lastFailedRequest = null;

    pushTurn({ id: nextId('turn'), role: 'user', text: question, timestamp: Date.now() });
    onChange();

    let outcome: { ok: boolean; restorePrompt?: string } = { ok: false };

    const hasContextItems = state.contextItems.length > 0;
    const selectedContext = state.contextItems.filter(
      (item) => item.selected === true && item.content.trim().length > 0
    );

    try {
      const result = await host.callServerTool({
        name: 'btw_ask',
        arguments: {
          question,
          provider: activeProvider,
          mode: state.mode,
          length: state.length,
          context: !hasContextItems ? params.context?.trim() || undefined : undefined,
          contextItems: selectedContext.length > 0 ? selectedContext : undefined,
          model: params.model || undefined,
          requestId,
          history: priorHistory,
        },
      });

      if (state.activeRequestId !== requestId) {
        return { ok: false };
      }

      const sc = (result.structuredContent ?? {}) as {
        answer?: string;
        model?: string;
        provider?: ProviderId;
        latencyMs?: number;
        usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
        message?: string;
        error?: string;
        normalizedError?: { code?: string; retryable?: boolean; httpStatus?: number };
      };

      const contentText = Array.isArray(result.content)
        ? result.content
            .map((c) => (c?.type === 'text' ? c.text ?? '' : ''))
            .join(' ')
            .trim()
        : '';

      if (result.isError) {
        const errCode = sc.normalizedError?.code ?? sc.error;
        const errText = sc.message || contentText || 'Request failed.';
        if (errCode === 'missing_api_key' || errCode === 'invalid_api_key') {
          state.providerStatus[activeProvider] = false;
          if (state.provider === activeProvider) {
            state.hasApiKey = false;
          }
        }
        if (errCode === 'invalid_configuration') {
          state.providerStatus[activeProvider] = false;
          state.hasApiKey = false;
          state.keyError = errText;
        }
        if (errCode === 'timeout') {
          state.requestStatus = 'timeout';
        } else if (errCode === 'cancelled') {
          state.requestStatus = 'cancelled';
        } else {
          state.requestStatus = 'error';
        }
        const retryable = sc.normalizedError?.retryable ?? errCode !== 'cancelled';
        state.lastFailedRequest = retryable
          ? { question, model: params.model, provider: activeProvider }
          : null;
        pushTurn({
          id: nextId('turn'),
          role: 'assistant',
          text: errCode === 'cancelled' ? 'Cancelled.' : `Error: ${errText}`,
          canRetry: retryable,
          isError: errCode !== 'cancelled',
          isCancelled: errCode === 'cancelled',
          errorCode: errCode,
          errorHttpStatus: sc.normalizedError?.httpStatus,
          errorProvider: activeProvider,
          timestamp: Date.now(),
        });
        outcome = errCode === 'cancelled' ? { ok: false } : { ok: false, restorePrompt: question };
      } else {
        state.requestStatus = 'completed';
        state.lastFailedRequest = null;
        if (sc.model) {
          recordRecentModel(activeProvider, sc.model);
        }
        pushTurn({
          id: nextId('turn'),
          role: 'assistant',
          text: sc.answer || contentText || '(Empty response)',
          promotionStatus: 'idle',
          model: sc.model,
          provider: sc.provider ?? activeProvider,
          latencyMs: typeof sc.latencyMs === 'number' ? sc.latencyMs : undefined,
          usage: sc.usage,
          timestamp: Date.now(),
        });
        outcome = { ok: true };
      }
    } catch (err) {
      if (state.activeRequestId !== requestId) {
        return { ok: false };
      }
      const msg = err instanceof Error ? err.message : String(err);
      state.requestStatus = 'error';
      state.lastFailedRequest = {
        question,
        model: params.model,
        provider: activeProvider,
      };
      pushTurn({
        id: nextId('turn'),
        role: 'assistant',
        text: `Error: ${msg}`,
        canRetry: true,
        isError: true,
        errorCode: 'network_error',
        errorProvider: activeProvider,
        timestamp: Date.now(),
      });
      outcome = { ok: false, restorePrompt: question };
    } finally {
      if (state.activeRequestId === requestId) {
        state.isSending = false;
        state.isCancelling = false;
        state.activeRequestId = null;
      }
      onChange();
    }

    return outcome;
  }

  async function saveApiKey(rawKey: string, provider: ProviderId = state.provider): Promise<boolean> {
    const key = rawKey.trim();
    if (!key) {
      state.keyError = 'API key cannot be empty.';
      onChange();
      return false;
    }

    state.keyError = null;
    onChange();

    try {
      const res = await host.callServerTool({
        name: 'btw_set_key',
        arguments: { apiKey: key, provider },
      });
      const sc = (res.structuredContent ?? {}) as { message?: string };
      const contentText = Array.isArray(res.content)
        ? res.content
            .map((c) => (c?.type === 'text' ? c.text ?? '' : ''))
            .join(' ')
            .trim()
        : '';
      if (res.isError) {
        state.keyError = sc.message || contentText || 'Failed to save API key.';
        onChange();
        return false;
      }
      state.providerStatus[provider] = true;
      if (state.provider === provider) {
        state.hasApiKey = true;
      }
      state.keyError = null;
      onChange();
      return true;
    } catch (err) {
      state.keyError = err instanceof Error ? err.message : 'Failed to save API key.';
      onChange();
      return false;
    }
  }

  function setProvider(provider: ProviderId): void {
    if (state.provider === provider) return;
    state.provider = provider;
    state.hasApiKey = Boolean(state.providerStatus[provider]);
    state.keyError = null;
    onChange();
  }

  async function cancelActiveRequest(): Promise<{
    cancelled: boolean;
    status: string;
  }> {
    const targetId = state.activeRequestId;
    if (!state.isSending || !targetId || state.isCancelling) {
      return { cancelled: false, status: 'idle' };
    }

    state.isCancelling = true;
    onChange();

    try {
      const res = await host.callServerTool({
        name: 'btw_cancel',
        arguments: { requestId: targetId },
      });
      const sc = (res.structuredContent ?? {}) as {
        cancelled?: boolean;
        status?: string;
      };

      if (state.activeRequestId !== targetId) {
        return { cancelled: Boolean(sc.cancelled), status: sc.status ?? 'stale' };
      }

      if (sc.cancelled) {
        state.isSending = false;
        state.isCancelling = false;
        state.activeRequestId = null;
        state.requestStatus = 'cancelled';
        pushTurn({
          id: nextId('turn'),
          role: 'assistant',
          text: 'Cancelled.',
          canRetry: false,
          isCancelled: true,
          timestamp: Date.now(),
        });
        onChange();
        return { cancelled: true, status: 'cancelled' };
      }

      state.isCancelling = false;
      onChange();
      return { cancelled: false, status: sc.status ?? 'not_found' };
    } catch {
      if (state.activeRequestId === targetId) {
        state.isCancelling = false;
        onChange();
      }
      return { cancelled: false, status: 'error' };
    }
  }

  async function retryLastRequest(): Promise<void> {
    if (state.isSending || !state.lastFailedRequest) return;
    const { question, model, provider } = state.lastFailedRequest;
    await sendQuestion({ question, model, provider });
  }

  async function promoteTurn(turnId: string): Promise<boolean> {
    if (!state.canSendToMain) return false;
    const turn = state.history.find((t) => t.id === turnId);
    if (
      !turn ||
      turn.role !== 'assistant' ||
      turn.promotionStatus === 'sending' ||
      turn.promotionStatus === 'sent'
    ) {
      return false;
    }

    turn.promotionStatus = 'sending';
    turn.promotionError = undefined;
    onChange();

    try {
      await host.sendMessage({
        role: 'user',
        content: [{ type: 'text', text: `[From Axiom]\n${turn.text}` }],
      });
      turn.promotionStatus = 'sent';
      onChange();
      return true;
    } catch (err) {
      turn.promotionStatus = 'failed';
      turn.promotionError = err instanceof Error ? err.message : 'Promotion failed';
      onChange();
      return false;
    }
  }

  function clearSession(): void {
    const targetId = state.activeRequestId;
    if (targetId) {
      void host
        .callServerTool({
          name: 'btw_cancel',
          arguments: { requestId: targetId },
        })
        .catch(() => {});
    }
    state.activeRequestId = null;
    state.isSending = false;
    state.isCancelling = false;
    state.requestStatus = 'idle';
    state.lastFailedRequest = null;
    state.history.length = 0;
    onChange();
  }

  function setManualContext(text: string): void {
    const idx = state.contextItems.findIndex((c) => c.id === 'manual');
    if (!text.trim()) {
      if (idx >= 0) {
        state.contextItems.splice(idx, 1);
        onChange();
      }
      return;
    }
    const existing = idx >= 0 ? state.contextItems[idx] : undefined;
    const item: ContextItem = {
      id: 'manual',
      type: 'manual',
      label: 'Manual snippet',
      content: text,
      selected: existing?.selected ?? true,
    };
    if (idx >= 0) {
      state.contextItems[idx] = item;
    } else {
      state.contextItems.unshift(item);
    }
    onChange();
  }

  function addContextItem(item: ContextItem): void {
    const idx = state.contextItems.findIndex((c) => c.id === item.id);
    const normalized: ContextItem = { ...item, selected: item.selected ?? true };
    if (idx >= 0) {
      state.contextItems[idx] = normalized;
    } else {
      state.contextItems.push(normalized);
    }
    onChange();
  }

  function toggleContextItem(id: string): void {
    const item = state.contextItems.find((c) => c.id === id);
    if (!item) return;
    item.selected = item.selected === false;
    onChange();
  }

  function removeContextItem(id: string): void {
    const idx = state.contextItems.findIndex((c) => c.id === id);
    if (idx >= 0) {
      state.contextItems.splice(idx, 1);
      onChange();
    }
  }

  function getContextPreview(): BudgetedContextResult {
    return assembleContextBudget(
      state.contextItems.map((item) => ({ ...item, selected: item.selected === true }))
    );
  }

  function setMode(mode: PromptPreset): void {
    state.mode = mode;
    onChange();
  }

  function setLength(length: AnswerLength): void {
    state.length = length;
    onChange();
  }

  function setModelCatalog(provider: ProviderId, models: ModelInfo[]): void {
    state.modelCatalog[provider] = models;
    onChange();
  }

  function recordRecentModel(provider: ProviderId, modelId: string): void {
    if (!modelId) return;
    const prev = state.recentModels[provider] ?? [];
    state.recentModels[provider] = [modelId, ...prev.filter((id) => id !== modelId)].slice(0, 5);
  }

  function toggleFavoriteModel(provider: ProviderId, modelId: string): boolean {
    if (!modelId) return false;
    const favs = state.favoriteModels[provider] ?? [];
    const exists = favs.includes(modelId);
    state.favoriteModels[provider] = exists
      ? favs.filter((id) => id !== modelId)
      : [modelId, ...favs];
    onChange();
    return !exists;
  }

  function getOrderedModelIds(provider: ProviderId, baseList: string[]): string[] {
    const favs = state.favoriteModels[provider] ?? [];
    const recents = state.recentModels[provider] ?? [];
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const id of [...favs, ...recents, ...baseList]) {
      if (baseList.includes(id) && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
    return ordered;
  }

  function getVerifiedModelBadges(provider: ProviderId, modelId: string): string[] {
    const info = (state.modelCatalog[provider] ?? []).find((m) => m.id === modelId);
    if (!info || info.capabilitySource !== 'provider_metadata') {
      return [];
    }
    const badges: string[] = [];
    if (typeof info.contextLength === 'number' && info.contextLength > 0) {
      badges.push(`${Math.round(info.contextLength / 1024)}k ctx`);
    }
    if (info.capabilities?.vision) badges.push('vision');
    if (info.capabilities?.tools) badges.push('tools');
    if (info.capabilities?.reasoning) badges.push('reasoning');
    return badges;
  }

  return {
    state,
    sendQuestion,
    saveApiKey,
    setProvider,
    setMode,
    setLength,
    setModelCatalog,
    recordRecentModel,
    toggleFavoriteModel,
    getOrderedModelIds,
    getVerifiedModelBadges,
    cancelActiveRequest,
    retryLastRequest,
    promoteTurn,
    clearSession,
    setManualContext,
    addContextItem,
    toggleContextItem,
    removeContextItem,
    getContextPreview,
  };
}
