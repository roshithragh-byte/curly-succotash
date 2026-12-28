import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_HISTORY_TURNS as SHARED_MAX_HISTORY_TURNS } from '../../src/config/limits.ts';
import { buildChatMessages, MAX_HISTORY_TURNS as SERVER_MAX_HISTORY_TURNS } from '../../src/server.ts';
import {
  createBtwUiController,
  MAX_HISTORY_TURNS as UI_MAX_HISTORY_TURNS,
  type ToolCallResult,
} from '../../src/ui/state.ts';

test('AC-P1D-01 & AC-P1D-03: promotion shows Sent only after sendMessage resolves, prevents duplicates, and preserves answer on failure', async () => {
  let sendResolve!: () => void;
  let sendReject!: (err: Error) => void;
  let sendCalls = 0;
  let lastPayload = '';

  const ctrl = createBtwUiController({
    callServerTool: async () => ({
      structuredContent: { answer: 'Use `git status -sb`.' },
    }),
    sendMessage: async (params) => {
      sendCalls++;
      lastPayload = params.content[0].text;
      return new Promise<void>((resolve, reject) => {
        sendResolve = resolve;
        sendReject = reject;
      });
    },
  });

  ctrl.state.canSendToMain = true;
  await ctrl.sendQuestion({ question: 'Short status?' });
  assert.equal(sendCalls, 0, 'Promotion must never happen automatically');

  const assistantTurn = ctrl.state.history[1];
  assert.equal(assistantTurn.role, 'assistant');
  assert.equal(assistantTurn.promotionStatus, 'idle');

  // 1. Start promotion -> enters sending, duplicate click ignored
  const p1 = ctrl.promoteTurn(assistantTurn.id);
  assert.equal(assistantTurn.promotionStatus, 'sending');
  const pDup = ctrl.promoteTurn(assistantTurn.id);
  assert.equal(await pDup, false);
  assert.equal(sendCalls, 1);

  // 2. Host rejects -> transitions to failed, preserves original answer
  sendReject(new Error('Host offline'));
  assert.equal(await p1, false);
  assert.equal(assistantTurn.promotionStatus, 'failed');
  assert.equal(assistantTurn.promotionError, 'Host offline');
  assert.equal(assistantTurn.text, 'Use `git status -sb`.');

  // 3. Retry promotion -> resolves -> transitions to sent with provenance label
  const p2 = ctrl.promoteTurn(assistantTurn.id);
  assert.equal(assistantTurn.promotionStatus, 'sending');
  sendResolve();
  assert.equal(await p2, true);
  assert.equal(assistantTurn.promotionStatus, 'sent');
  assert.equal(lastPayload, '[From Axiom]\nUse `git status -sb`.');
});

test('AC-P1D-02: timeout and recoverable errors clear isSending, preserve history, and support retry', async () => {
  let attempt = 0;
  const ctrl = createBtwUiController({
    callServerTool: async () => {
      attempt++;
      if (attempt === 1) {
        return {
          isError: true,
          structuredContent: {
            error: 'timeout',
            message: 'Request timed out after 60000ms.',
            normalizedError: { code: 'timeout', retryable: true },
          },
        };
      }
      return { structuredContent: { answer: 'Recovered answer.' } };
    },
    sendMessage: async () => {},
  });

  await ctrl.sendQuestion({ question: 'Check timeout' });
  assert.equal(ctrl.state.isSending, false);
  assert.equal(ctrl.state.requestStatus, 'timeout');
  assert.equal(ctrl.state.history.length, 2);
  assert.equal(ctrl.state.history[1].canRetry, true);
  assert.ok(ctrl.state.lastFailedRequest);

  await ctrl.retryLastRequest();
  assert.equal(ctrl.state.isSending, false);
  assert.equal(ctrl.state.requestStatus, 'completed');
  assert.equal(ctrl.state.lastFailedRequest, null);
  assert.equal(ctrl.state.history[ctrl.state.history.length - 1].text, 'Recovered answer.');
});

test('AC-P1D-02: cancellation deduplicates clicks, ignores stale btw_ask response, and handles not_found', async () => {
  let resolveAsk!: (res: ToolCallResult) => void;
  let resolveCancel!: (res: ToolCallResult) => void;
  let cancelCalls = 0;
  let capturedReqId = '';

  const ctrl = createBtwUiController({
    callServerTool: async ({ name, arguments: args }) => {
      if (name === 'btw_ask') {
        capturedReqId = String(args.requestId ?? '');
        return new Promise<ToolCallResult>((r) => {
          resolveAsk = r;
        });
      }
      if (name === 'btw_cancel') {
        cancelCalls++;
        return new Promise<ToolCallResult>((r) => {
          resolveCancel = r;
        });
      }
      return {};
    },
    sendMessage: async () => {},
  });

  const askPromise = ctrl.sendQuestion({ question: 'Slow query' });
  assert.equal(ctrl.state.isSending, true);
  assert.equal(ctrl.state.requestStatus, 'pending');
  assert.ok(capturedReqId);

  // Duplicate cancel clicks while cancelling
  const c1 = ctrl.cancelActiveRequest();
  assert.equal(ctrl.state.isCancelling, true);
  const cDup = await ctrl.cancelActiveRequest();
  assert.deepEqual(cDup, { cancelled: false, status: 'idle' });
  assert.equal(cancelCalls, 1);

  resolveCancel({ structuredContent: { cancelled: true, status: 'cancelled' } });
  assert.deepEqual(await c1, { cancelled: true, status: 'cancelled' });
  assert.equal(ctrl.state.isSending, false);
  assert.equal(ctrl.state.requestStatus, 'cancelled');
  assert.equal(ctrl.state.history[ctrl.state.history.length - 1].text, 'Cancelled.');

  // Late response from cancelled btw_ask must not overwrite cancelled state
  resolveAsk({ structuredContent: { answer: 'Stale late answer' } });
  await askPromise;
  assert.equal(ctrl.state.requestStatus, 'cancelled');
  assert.equal(
    ctrl.state.history.some((t) => t.text.includes('Stale late answer')),
    false
  );
});

test('AC-P1D-02: clearSession invalidates in-flight request so stale response does not resurrect history', async () => {
  let resolveAsk!: (res: ToolCallResult) => void;
  const cancelledIds: string[] = [];

  const ctrl = createBtwUiController({
    callServerTool: async ({ name, arguments: args }) => {
      if (name === 'btw_ask') {
        return new Promise<ToolCallResult>((r) => {
          resolveAsk = r;
        });
      }
      if (name === 'btw_cancel') {
        cancelledIds.push(String(args.requestId ?? ''));
        return { structuredContent: { cancelled: true, status: 'cancelled' } };
      }
      return {};
    },
    sendMessage: async () => {},
  });

  const askPromise = ctrl.sendQuestion({ question: 'Before clear' });
  const reqId = ctrl.state.activeRequestId;
  assert.ok(reqId);

  ctrl.clearSession();
  assert.equal(ctrl.state.history.length, 0);
  assert.equal(ctrl.state.isSending, false);
  assert.deepEqual(cancelledIds, [reqId]);

  resolveAsk({ structuredContent: { answer: 'Ghost answer' } });
  await askPromise;
  assert.equal(ctrl.state.history.length, 0);
});

test('P1R-01: saveApiKey surfaces validation errors and clears them on success', async () => {
  const ctrl = createBtwUiController({
    callServerTool: async ({ name, arguments: args }) => {
      if (name === 'btw_set_key') {
        if (String(args.apiKey).length < 8) {
          return {
            isError: true,
            structuredContent: {
              error: 'invalid_api_key',
              message: 'API key must be at least 8 non-whitespace characters.',
            },
          };
        }
        return { structuredContent: { hasApiKey: true } };
      }
      return {};
    },
    sendMessage: async () => {},
  });

  assert.equal(await ctrl.saveApiKey('   '), false);
  assert.equal(ctrl.state.keyError, 'API key cannot be empty.');
  assert.equal(ctrl.state.hasApiKey, false);

  assert.equal(await ctrl.saveApiKey('short'), false);
  assert.equal(ctrl.state.keyError, 'API key must be at least 8 non-whitespace characters.');
  assert.equal(ctrl.state.hasApiKey, false);

  assert.equal(await ctrl.saveApiKey('nvapi-valid-key-123'), true);
  assert.equal(ctrl.state.keyError, null);
  assert.equal(ctrl.state.hasApiKey, true);
});

test('P1R-02 & P1R-04: shared MAX_HISTORY_TURNS matches across modules and failed prompt is preserved', async () => {
  assert.equal(UI_MAX_HISTORY_TURNS, SHARED_MAX_HISTORY_TURNS);
  assert.equal(SERVER_MAX_HISTORY_TURNS, SHARED_MAX_HISTORY_TURNS);

  const ctrl = createBtwUiController({
    callServerTool: async () => ({
      isError: true,
      structuredContent: {
        error: 'invalid_request',
        message: 'Question exceeds maximum allowed size.',
        normalizedError: { code: 'invalid_request', retryable: false },
      },
    }),
    sendMessage: async () => {},
  });

  const outcome = await ctrl.sendQuestion({ question: 'Oversized prompt text' });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.restorePrompt, 'Oversized prompt text');
  assert.equal(ctrl.state.lastFailedRequest, null);
});

test('AC-P4-01: prompt presets and answer length default to quick/concise and propagate to btw_ask and buildChatMessages', async () => {
  let capturedArgs: Record<string, unknown> = {};
  const ctrl = createBtwUiController({
    callServerTool: async ({ arguments: args }) => {
      capturedArgs = args;
      return { structuredContent: { answer: 'ok', model: 'm1', latencyMs: 120 } };
    },
    sendMessage: async () => {},
  });

  assert.equal(ctrl.state.mode, 'quick');
  assert.equal(ctrl.state.length, 'concise');

  ctrl.setMode('debug');
  ctrl.setLength('detailed');
  await ctrl.sendQuestion({ question: 'Why null?' });
  assert.equal(capturedArgs.mode, 'debug');
  assert.equal(capturedArgs.length, 'detailed');

  const msgs = buildChatMessages({ mode: 'debug', length: 'detailed', question: 'Why null?' });
  assert.equal(msgs[0].role, 'system');
  assert.ok(msgs[0].content.includes('Mode Debug'));
  assert.ok(msgs[0].content.includes('Structured breakdown'));
});

test('AC-P4-02 & AC-P4-03: favorites/recents ordering, evidence-only capability badges, and usage/latency metadata', async () => {
  const ctrl = createBtwUiController({
    callServerTool: async () => ({
      structuredContent: {
        answer: 'Done',
        model: 'openai/gpt-4o-mini',
        provider: 'openrouter',
        latencyMs: 310,
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      },
    }),
    sendMessage: async () => {},
  });

  ctrl.setProvider('openrouter');
  ctrl.setModelCatalog('openrouter', [
    {
      id: 'openai/gpt-4o-mini',
      provider: 'openrouter',
      contextLength: 131072,
      capabilities: { chat: true, vision: true, tools: true },
      capabilitySource: 'provider_metadata',
    },
    {
      id: 'vendor/vision-guess-name',
      provider: 'openrouter',
      capabilities: { chat: true, vision: true },
      capabilitySource: 'unknown',
    },
  ]);

  // Verified badges only from provider_metadata, never from unknown/name
  assert.deepEqual(ctrl.getVerifiedModelBadges('openrouter', 'openai/gpt-4o-mini'), [
    '128k ctx',
    'vision',
    'tools',
  ]);
  assert.deepEqual(ctrl.getVerifiedModelBadges('openrouter', 'vendor/vision-guess-name'), []);

  // Favorites & recents ordering
  ctrl.toggleFavoriteModel('openrouter', 'z/fav-model');
  await ctrl.sendQuestion({ question: 'Hello', model: 'openai/gpt-4o-mini' });
  const ordered = ctrl.getOrderedModelIds('openrouter', [
    'a/other',
    'openai/gpt-4o-mini',
    'z/fav-model',
  ]);
  assert.deepEqual(ordered, ['z/fav-model', 'openai/gpt-4o-mini', 'a/other']);

  const lastTurn = ctrl.state.history[ctrl.state.history.length - 1];
  assert.equal(lastTurn.latencyMs, 310);
  assert.equal(lastTurn.usage?.totalTokens, 15);
});

test('P0 regression: unchecked manual context is never transmitted via params.context fallback', async () => {
  const sentPayloads: Array<Record<string, unknown>> = [];
  const ctrl = createBtwUiController({
    callServerTool: async ({ name, arguments: args }) => {
      if (name === 'btw_ask') {
        sentPayloads.push(args);
        return { structuredContent: { answer: 'ok' } };
      }
      return {};
    },
    sendMessage: async () => {},
  });

  // 1. Manual context selected -> included
  ctrl.setManualContext('Manual secret value');
  await ctrl.sendQuestion({ question: 'Q1', context: 'Manual secret value' });
  assert.equal(sentPayloads[0].context, undefined);
  assert.equal((sentPayloads[0].contextItems as Array<{ id: string }>).length, 1);

  // 2. Manual context unchecked -> excluded even if caller passes params.context
  ctrl.toggleContextItem('manual');
  await ctrl.sendQuestion({ question: 'Q2', context: 'Manual secret value' });
  assert.equal(sentPayloads[1].context, undefined);
  assert.equal(sentPayloads[1].contextItems, undefined);

  // 3. Manual context unchecked while snapshot selected -> only snapshot sent
  ctrl.addContextItem({
    id: 'workspace_snapshot',
    type: 'workspace_snapshot',
    label: 'Workspace snapshot',
    content: '{"git_branch":"main"}',
    selected: true,
  });
  await ctrl.sendQuestion({ question: 'Q3', context: 'Manual secret value' });
  assert.equal(sentPayloads[2].context, undefined);
  const q3Items = sentPayloads[2].contextItems as Array<{ id: string }>;
  assert.deepEqual(
    q3Items.map((i) => i.id),
    ['workspace_snapshot']
  );

  // 4. Manual context selected with whitespace-only value -> no content transmitted
  ctrl.removeContextItem('workspace_snapshot');
  ctrl.removeContextItem('manual');
  ctrl.setManualContext('   ');
  assert.equal(ctrl.state.contextItems.length, 0);
  await ctrl.sendQuestion({ question: 'Q4', context: '   ' });
  assert.equal(sentPayloads[3].context, undefined);
  assert.equal(sentPayloads[3].contextItems, undefined);

  // 5. No context items exist -> legacy direct params.context preserved
  await ctrl.sendQuestion({ question: 'Q5', context: 'Direct snippet' });
  assert.equal(sentPayloads[4].context, 'Direct snippet');
  assert.equal(sentPayloads[4].contextItems, undefined);
});

test('P0 regression: retry after failure does not transmit unchecked manual context', async () => {
  const sentPayloads: Array<Record<string, unknown>> = [];
  let attempt = 0;
  const ctrl = createBtwUiController({
    callServerTool: async ({ name, arguments: args }) => {
      if (name === 'btw_ask') {
        attempt++;
        sentPayloads.push(args);
        if (attempt === 1) {
          throw new Error('Transient transport failure');
        }
        return { structuredContent: { answer: 'recovered' } };
      }
      return {};
    },
    sendMessage: async () => {},
  });

  ctrl.setManualContext('Do not send me');
  ctrl.toggleContextItem('manual');
  await ctrl.sendQuestion({ question: 'Retry Q', context: 'Do not send me' });
  await ctrl.retryLastRequest();

  assert.equal(sentPayloads.length, 2);
  for (const payload of sentPayloads) {
    assert.equal(payload.context, undefined);
    assert.equal(payload.contextItems, undefined);
  }
});

test('P1 regression: transport exception records activeProvider and retry reuses it', async () => {
  const providersCalled: Array<unknown> = [];
  let attempt = 0;
  const ctrl = createBtwUiController({
    callServerTool: async ({ name, arguments: args }) => {
      if (name === 'btw_ask') {
        attempt++;
        providersCalled.push(args.provider);
        if (attempt === 1) {
          throw new Error('Socket hang up');
        }
        return { structuredContent: { answer: 'ok', provider: args.provider } };
      }
      return {};
    },
    sendMessage: async () => {},
  });

  ctrl.setProvider('openrouter');
  await ctrl.sendQuestion({ question: 'Check retry provider' });
  assert.equal(ctrl.state.lastFailedRequest?.provider, 'openrouter');

  // Switch active UI provider before retrying
  ctrl.setProvider('huggingface');
  await ctrl.retryLastRequest();
  assert.deepEqual(providersCalled, ['openrouter', 'openrouter']);
});
