import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  boundHistory,
  createBtwServer,
  MAX_CONTEXT_BYTES,
  MAX_HISTORY_BYTES,
  MAX_HISTORY_TURNS,
  MAX_QUESTION_BYTES,
} from '../../src/server.ts';

async function setupReliabilityHarness(options: {
  fetchImpl: typeof fetch;
  askTimeoutMs?: number;
}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-rel-'));
  const server = createBtwServer({
    dataDir: tmpDir,
    fetchImpl: options.fetchImpl,
    env: { NVIDIA_API_KEY: 'nvapi-test-key' },
    askTimeoutMs: options.askTimeoutMs ?? 5_000,
    appHtmlPath: path.join(process.cwd(), 'dist', 'app.html'),
  });
  const client = new Client({ name: 'btw-rel-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return {
    client,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

function abortableHangFetch(onSignal?: (signal: AbortSignal) => void): typeof fetch {
  return ((_url: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (signal) {
        onSignal?.(signal);
        if (signal.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        signal.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true }
        );
      }
    })) as unknown as typeof fetch;
}

test('AC-P1B-01: btw_ask aborts hung fetch at configured timeout and returns normalized timeout error', async () => {
  let sawAbort = false;
  const harness = await setupReliabilityHarness({
    askTimeoutMs: 40,
    fetchImpl: abortableHangFetch((sig) => {
      sig.addEventListener('abort', () => {
        sawAbort = true;
      });
    }),
  });
  try {
    const res = await harness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'Hung request?' },
    });
    assert.equal(sawAbort, true);
    assert.equal(res.isError, true);
    const sc = res.structuredContent as {
      error?: string;
      normalizedError?: { code?: string; retryable?: boolean };
    };
    assert.equal(sc.error, 'timeout');
    assert.equal(sc.normalizedError?.code, 'timeout');
    assert.equal(sc.normalizedError?.retryable, true);
  } finally {
    await harness.close();
  }
});

test('AC-P1B-02: btw_cancel aborts in-flight btw_ask and returns cancelled', async () => {
  let fetchStartedResolve!: () => void;
  const fetchStarted = new Promise<void>((r) => {
    fetchStartedResolve = r;
  });

  const harness = await setupReliabilityHarness({
    askTimeoutMs: 5_000,
    fetchImpl: abortableHangFetch(() => {
      fetchStartedResolve();
    }),
  });
  try {
    const askPromise = harness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'Cancel me', requestId: 'req-cancel-1' },
    });
    await fetchStarted;

    const cancelRes = await harness.client.callTool({
      name: 'btw_cancel',
      arguments: { requestId: 'req-cancel-1' },
    });
    assert.deepEqual(cancelRes.structuredContent, {
      cancelled: true,
      requestId: 'req-cancel-1',
      status: 'cancelled',
    });

    const askRes = await askPromise;
    assert.equal(askRes.isError, true);
    const sc = askRes.structuredContent as {
      error?: string;
      normalizedError?: { code?: string; retryable?: boolean };
    };
    assert.equal(sc.error, 'cancelled');
    assert.equal(sc.normalizedError?.retryable, false);
  } finally {
    await harness.close();
  }
});

test('AC-P1B-02: MCP SDK notifications/cancelled aborts in-flight fetch via extra.signal', async () => {
  let fetchStartedResolve!: () => void;
  const fetchStarted = new Promise<void>((r) => {
    fetchStartedResolve = r;
  });
  let fetchSignalAborted = false;

  const harness = await setupReliabilityHarness({
    askTimeoutMs: 5_000,
    fetchImpl: abortableHangFetch((sig) => {
      sig.addEventListener('abort', () => {
        fetchSignalAborted = true;
      });
      fetchStartedResolve();
    }),
  });
  try {
    const clientAbort = new AbortController();
    const askPromise = harness.client.callTool(
      {
        name: 'btw_ask',
        arguments: { question: 'SDK cancel', requestId: 'req-sdk-1' },
      },
      undefined,
      { signal: clientAbort.signal }
    );
    await fetchStarted;
    clientAbort.abort();

    await assert.rejects(askPromise);
    // Give server microtask a moment to process notifications/cancelled
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(fetchSignalAborted, true);
  } finally {
    await harness.close();
  }
});

test('AC-P1B-03: btw_cancel on unknown or completed requestId is a safe no-op', async () => {
  const okFetch = (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
      status: 200,
    })) as unknown as typeof fetch;

  const harness = await setupReliabilityHarness({ fetchImpl: okFetch });
  try {
    const unknownRes = await harness.client.callTool({
      name: 'btw_cancel',
      arguments: { requestId: 'does-not-exist' },
    });
    assert.deepEqual(unknownRes.structuredContent, {
      cancelled: false,
      requestId: 'does-not-exist',
      status: 'not_found',
    });

    await harness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'Done quickly', requestId: 'req-done-1' },
    });
    const afterRes = await harness.client.callTool({
      name: 'btw_cancel',
      arguments: { requestId: 'req-done-1' },
    });
    assert.deepEqual(afterRes.structuredContent, {
      cancelled: false,
      requestId: 'req-done-1',
      status: 'not_found',
    });
  } finally {
    await harness.close();
  }
});

test('AC-P1B-04: boundHistory caps turns and bytes; oversized question/context rejected before fetch', async () => {
  const manyTurns = Array.from({ length: MAX_HISTORY_TURNS + 5 }, (_, i) => ({
    role: 'user' as const,
    text: `turn-${i}`,
  }));
  const boundedTurns = boundHistory(manyTurns);
  assert.equal(boundedTurns.truncated, true);
  assert.equal(boundedTurns.turns.length, MAX_HISTORY_TURNS);
  assert.equal(boundedTurns.turns[0].text, 'turn-5');

  const largeTurn = { role: 'user' as const, text: 'x'.repeat(MAX_HISTORY_BYTES / 2 + 100) };
  const boundedBytes = boundHistory([largeTurn, largeTurn]);
  assert.equal(boundedBytes.truncated, true);
  assert.equal(boundedBytes.turns.length, 1);

  let fetchCalled = false;
  const spyFetch = (async () => {
    fetchCalled = true;
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;

  const harness = await setupReliabilityHarness({ fetchImpl: spyFetch });
  try {
    const bigQuestion = await harness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'q'.repeat(MAX_QUESTION_BYTES + 1) },
    });
    assert.equal(bigQuestion.isError, true);
    assert.equal((bigQuestion.structuredContent as { error?: string }).error, 'invalid_request');
    assert.equal(fetchCalled, false);

    const bigContext = await harness.client.callTool({
      name: 'btw_ask',
      arguments: {
        question: 'ok',
        context: 'c'.repeat(MAX_CONTEXT_BYTES + 1),
      },
    });
    assert.equal(bigContext.isError, true);
    assert.equal((bigContext.structuredContent as { error?: string }).error, 'invalid_request');
    assert.equal(fetchCalled, false);
  } finally {
    await harness.close();
  }
});

test('AC-P1B-05: normalizes HTTP 401/403/5xx, malformed JSON, and empty choices', async () => {
  const responses: Array<() => Response> = [
    () => new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), { status: 401 }),
    () => new Response(JSON.stringify({ detail: 'Bad Gateway' }), { status: 502 }),
    () => new Response('not-json', { status: 200 }),
    () => new Response(JSON.stringify({ choices: [] }), { status: 200 }),
  ];
  let idx = 0;
  const seqFetch = (async () => responses[idx++]()) as unknown as typeof fetch;

  const harness = await setupReliabilityHarness({ fetchImpl: seqFetch });
  try {
    const r401 = await harness.client.callTool({ name: 'btw_ask', arguments: { question: '1' } });
    assert.deepEqual((r401.structuredContent as { normalizedError?: unknown }).normalizedError, {
      code: 'invalid_api_key',
      message: 'Unauthorized',
      provider: 'nvidia',
      httpStatus: 401,
      retryable: false,
    });

    const r502 = await harness.client.callTool({ name: 'btw_ask', arguments: { question: '2' } });
    assert.deepEqual((r502.structuredContent as { normalizedError?: unknown }).normalizedError, {
      code: 'provider_unavailable',
      message: 'Bad Gateway',
      provider: 'nvidia',
      httpStatus: 502,
      retryable: true,
    });

    const rMalformed = await harness.client.callTool({ name: 'btw_ask', arguments: { question: '3' } });
    assert.equal((rMalformed.structuredContent as { error?: string }).error, 'malformed_response');

    const rEmpty = await harness.client.callTool({ name: 'btw_ask', arguments: { question: '4' } });
    assert.equal((rEmpty.structuredContent as { error?: string }).error, 'malformed_response');
  } finally {
    await harness.close();
  }
});

test('concurrency race: reusing requestId supersedes first without breaking second cancellation', async () => {
  let callCount = 0;
  let secondStartedResolve!: () => void;
  const secondStarted = new Promise<void>((r) => {
    secondStartedResolve = r;
  });

  const raceFetch = ((_url: string | URL | Request, init?: RequestInit) => {
    callCount++;
    const myCall = callCount;
    return new Promise<Response>((_resolve, reject) => {
      const sig = init?.signal;
      if (myCall === 2) secondStartedResolve();
      sig?.addEventListener(
        'abort',
        () => reject(new DOMException('Aborted', 'AbortError')),
        { once: true }
      );
    });
  }) as unknown as typeof fetch;

  const harness = await setupReliabilityHarness({ fetchImpl: raceFetch, askTimeoutMs: 5_000 });
  try {
    const first = harness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'first', requestId: 'shared-id' },
    });
    // Wait a tick so first registers in activeRequests
    await new Promise((r) => setTimeout(r, 15));

    const second = harness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'second', requestId: 'shared-id' },
    });
    await secondStarted;

    const firstRes = await first;
    assert.equal((firstRes.structuredContent as { error?: string }).error, 'cancelled');

    // Second request must still be cancellable via btw_cancel
    const cancelSecond = await harness.client.callTool({
      name: 'btw_cancel',
      arguments: { requestId: 'shared-id' },
    });
    assert.deepEqual(cancelSecond.structuredContent, {
      cancelled: true,
      requestId: 'shared-id',
      status: 'cancelled',
    });

    const secondRes = await second;
    assert.equal((secondRes.structuredContent as { error?: string }).error, 'cancelled');
  } finally {
    await harness.close();
  }
});

test('Review CRITICAL C3 & C5 regressions: btw_ask caps contextItems/history, blocks redirects, and bounds response bytes', async () => {
  const capturedInits: Array<RequestInit | undefined> = [];
  let oversizedMode = false;
  const spyFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    capturedInits.push(init);
    if (oversizedMode) {
      return new Response('x'.repeat(1024 * 1024 + 64), { status: 200 });
    }
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'ok' } }] }),
      { status: 200 }
    );
  }) as unknown as typeof fetch;

  const harness = await setupReliabilityHarness({ fetchImpl: spyFetch });
  try {
    // 1. Oversized contextItems count rejected before fetch
    const tooManyItems = Array.from({ length: 21 }, (_, i) => ({
      id: `i-${i}`,
      type: 'manual' as const,
      label: `Item ${i}`,
      content: 'hi',
      selected: true,
    }));
    const resManyItems = await harness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'ok', contextItems: tooManyItems },
    });
    assert.equal(resManyItems.isError, true);
    assert.equal((resManyItems.structuredContent as { error?: string }).error, 'invalid_request');
    assert.equal(capturedInits.length, 0);

    // 2. Oversized history count rejected before fetch
    const tooManyHistory = Array.from({ length: 65 }, (_, i) => ({
      role: 'user' as const,
      text: `m-${i}`,
    }));
    const resManyHist = await harness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'ok', history: tooManyHistory },
    });
    assert.equal(resManyHist.isError, true);
    assert.equal((resManyHist.structuredContent as { error?: string }).error, 'invalid_request');
    assert.equal(capturedInits.length, 0);

    // 3. Valid call sends redirect: 'error'
    const okRes = await harness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'check redirect' },
    });
    assert.equal(okRes.isError, undefined);
    assert.equal(capturedInits[0]?.redirect, 'error');

    // 4. Oversized upstream response rejected cleanly
    oversizedMode = true;
    const bigResp = await harness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'check body cap' },
    });
    assert.equal(bigResp.isError, true);
    assert.ok((bigResp.structuredContent as { message?: string }).message?.includes('exceeded'));
  } finally {
    await harness.close();
  }
});
