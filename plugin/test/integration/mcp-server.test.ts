import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createBtwServer, FALLBACK_CHAT_MODELS } from '../../src/server.ts';

async function setupClientServer(options: {
  dataDir: string;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
}) {
  const server = createBtwServer({
    dataDir: options.dataDir,
    fetchImpl: options.fetchImpl,
    env: options.env ?? {},
    cwd: options.cwd,
    appHtmlPath: path.join(process.cwd(), 'dist', 'app.html'),
  });
  const client = new Client({ name: 'btw-test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return {
    client,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
    },
  };
}

test('MCP server exposes isolated app-only tools and ui://btw/app.html resource', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-test-'));
  const { client, close } = await setupClientServer({ dataDir: tmpDir });
  try {
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((t) => [t.name, t]));

    const openBtw = byName.get('open_btw');
    assert.ok(openBtw);
    assert.deepEqual(openBtw._meta?.ui, { resourceUri: 'ui://btw/app.html' });
    assert.deepEqual(openBtw._meta?.['com.google.antigravity/ui'], {
      entrypoints: [{ type: 'aux_pane', title: 'Axiom' }],
    });
    assert.ok(openBtw.description && !openBtw.description.includes('NVIDIA NIM free models'));

    const btwAsk = byName.get('btw_ask');
    assert.ok(btwAsk);
    assert.ok(!btwAsk.title?.includes('NVIDIA NIM'));
    assert.ok(btwAsk.description && !btwAsk.description.includes('via NVIDIA NIM'));

    for (const appToolName of [
      'btw_list_models',
      'btw_ask',
      'btw_cancel',
      'btw_set_key',
      'btw_workspace_snapshot',
      'btw_read_file_excerpt',
    ]) {
      const tool = byName.get(appToolName);
      assert.ok(tool, `Missing tool ${appToolName}`);
      assert.deepEqual(tool._meta?.ui, { visibility: ['app'] });
    }

    const { resources } = await client.listResources();
    assert.ok(resources.some((r) => r.uri === 'ui://btw/app.html'));
    const resource = await client.readResource({ uri: 'ui://btw/app.html' });
    assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app');
    assert.ok(
      'text' in resource.contents[0] &&
        resource.contents[0].text.includes('Axiom') &&
        !resource.contents[0].text.includes('BTW Side-Chat')
    );
  } finally {
    await close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('open_btw and btw_set_key report hasApiKey accurately', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-test-'));
  const { client, close } = await setupClientServer({ dataDir: tmpDir });
  try {
    const initial = await client.callTool({
      name: 'open_btw',
      arguments: { context: 'ctx', question: 'q?' },
    });
    assert.deepEqual(initial.structuredContent, {
      context: 'ctx',
      question: 'q?',
      provider: 'nvidia',
      hasApiKey: false,
      providerStatus: { nvidia: false, openrouter: false, huggingface: false },
    });

    const saveRes = await client.callTool({
      name: 'btw_set_key',
      arguments: { apiKey: 'nvapi-test-key' },
    });
    assert.deepEqual(saveRes.structuredContent, { hasApiKey: true, provider: 'nvidia' });

    const after = await client.callTool({
      name: 'open_btw',
      arguments: {},
    });
    assert.deepEqual(after.structuredContent, {
      context: '',
      question: '',
      provider: 'nvidia',
      hasApiKey: true,
      providerStatus: { nvidia: true, openrouter: false, huggingface: false },
    });
  } finally {
    await close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('btw_list_models filters live models and falls back on fetch failure', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-test-'));
  const okFetch = (async () =>
    new Response(
      JSON.stringify({
        data: [
          { id: 'google/gemma-3-12b-it' },
          { id: 'nvidia/nv-embedqa-e5-v5' },
          { id: 'nvidia/nemotron-3.5-lightning-30b-a3b' },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as unknown as typeof fetch;

  const liveHarness = await setupClientServer({ dataDir: tmpDir, fetchImpl: okFetch });
  try {
    const res = await liveHarness.client.callTool({ name: 'btw_list_models', arguments: {} });
    const sc = res.structuredContent as {
      provider?: string;
      chatModels?: string[];
      allModels?: string[];
      live?: boolean;
      models?: unknown[];
    };
    assert.equal(sc.provider, 'nvidia');
    assert.equal(sc.live, true);
    assert.deepEqual(sc.chatModels, [
      'google/gemma-3-12b-it',
      'nvidia/nemotron-3.5-lightning-30b-a3b',
    ]);
    assert.deepEqual(sc.allModels, [
      'google/gemma-3-12b-it',
      'nvidia/nemotron-3.5-lightning-30b-a3b',
      'nvidia/nv-embedqa-e5-v5',
    ]);
    assert.equal(sc.models?.length, 2);
  } finally {
    await liveHarness.close();
  }

  const failFetch = (async () => {
    throw new Error('offline');
  }) as unknown as typeof fetch;

  const fallbackHarness = await setupClientServer({ dataDir: tmpDir, fetchImpl: failFetch });
  try {
    const res = await fallbackHarness.client.callTool({ name: 'btw_list_models', arguments: {} });
    const sc = res.structuredContent as {
      provider?: string;
      chatModels?: string[];
      allModels?: string[];
      live?: boolean;
    };
    assert.equal(sc.provider, 'nvidia');
    assert.equal(sc.live, false);
    assert.deepEqual(sc.chatModels, FALLBACK_CHAT_MODELS);
    assert.deepEqual(sc.allModels, FALLBACK_CHAT_MODELS);
  } finally {
    await fallbackHarness.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('btw_ask handles missing key, successful chat, HTTP errors, and network errors', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-test-'));
  let capturedBody: { model?: string; messages?: Array<{ role: string; content: string }> } = {};

  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    capturedBody = JSON.parse(String(init?.body ?? '{}'));
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: 'Use `git status -sb`.' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  // 1. Missing key
  const noKeyHarness = await setupClientServer({ dataDir: tmpDir, fetchImpl: mockFetch });
  try {
    const res = await noKeyHarness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'How to check branch?' },
    });
    assert.equal(res.isError, true);
    assert.equal((res.structuredContent as { error?: string }).error, 'missing_api_key');
  } finally {
    await noKeyHarness.close();
  }

  // 2. Success with env key, context, and history
  const okHarness = await setupClientServer({
    dataDir: tmpDir,
    fetchImpl: mockFetch,
    env: { NVIDIA_API_KEY: 'nvapi-test-123' },
  });
  try {
    const res = await okHarness.client.callTool({
      name: 'btw_ask',
      arguments: {
        question: 'Short flag?',
        context: 'Checking git state',
        model: 'google/gemma-3-12b-it',
        history: [
          { role: 'user', text: 'First q' },
          { role: 'model', text: 'First a' },
        ],
      },
    });
    assert.equal(res.isError, undefined);
    assert.equal((res.structuredContent as { answer?: string }).answer, 'Use `git status -sb`.');
    assert.equal((res.structuredContent as { model?: string }).model, 'google/gemma-3-12b-it');
    assert.equal(typeof (res.structuredContent as { requestId?: string }).requestId, 'string');
    assert.equal(capturedBody.model, 'google/gemma-3-12b-it');
    assert.equal(capturedBody.messages?.[0].role, 'system');
    assert.equal(capturedBody.messages?.[2].role, 'assistant');
    assert.ok(capturedBody.messages?.[3].content.includes('Checking git state'));
  } finally {
    await okHarness.close();
  }

  // 3. Upstream HTTP error
  const httpErrFetch = (async () =>
    new Response(JSON.stringify({ error: { message: 'Rate limit exceeded' } }), {
      status: 429,
    })) as unknown as typeof fetch;
  const errHarness = await setupClientServer({
    dataDir: tmpDir,
    fetchImpl: httpErrFetch,
    env: { NVIDIA_API_KEY: 'nvapi-test-123' },
  });
  try {
    const res = await errHarness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'Hello' },
    });
    assert.equal(res.isError, true);
    assert.deepEqual(res.structuredContent, {
      error: 'rate_limited',
      message: 'Rate limit exceeded',
      normalizedError: {
        code: 'rate_limited',
        message: 'Rate limit exceeded',
        provider: 'nvidia',
        httpStatus: 429,
        retryable: true,
      },
    });
  } finally {
    await errHarness.close();
  }

  // 4. Network error
  const netErrFetch = (async () => {
    throw new Error('ECONNREFUSED');
  }) as unknown as typeof fetch;
  const netHarness = await setupClientServer({
    dataDir: tmpDir,
    fetchImpl: netErrFetch,
    env: { NVIDIA_API_KEY: 'nvapi-test-123' },
  });
  try {
    const res = await netHarness.client.callTool({
      name: 'btw_ask',
      arguments: { question: 'Hello' },
    });
    assert.equal(res.isError, true);
    assert.deepEqual(res.structuredContent, {
      error: 'network_error',
      message: 'ECONNREFUSED',
      normalizedError: {
        code: 'network_error',
        message: 'ECONNREFUSED',
        provider: 'nvidia',
        retryable: true,
      },
    });
  } finally {
    await netHarness.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('btw_workspace_snapshot returns read-only workspace metadata', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-test-'));
  const { client, close } = await setupClientServer({
    dataDir: tmpDir,
    cwd: path.resolve(process.cwd(), '..'),
  });
  try {
    const res = await client.callTool({ name: 'btw_workspace_snapshot', arguments: {} });
    const sc = res.structuredContent as {
      snapshot?: {
        cwd: string;
        git_branch: string;
        modified_files: string[];
        top_level_entries: string[];
      };
    };
    assert.ok(sc.snapshot);
    assert.ok(sc.snapshot.top_level_entries.includes('SKILL.md'));
    assert.ok(Array.isArray(sc.snapshot.modified_files));
    assert.equal(typeof sc.snapshot.git_branch, 'string');
  } finally {
    await close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Review CRITICAL C4 regression: btw_workspace_snapshot disables core.fsmonitor, core.hooksPath, and optional locks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-c4-'));
  const dataDir = path.join(tmpDir, 'data');
  const repoDir = path.join(tmpDir, 'repo');
  const hooksDir = path.join(tmpDir, 'hooks');
  const shimDir = path.join(tmpDir, 'shim-bin');
  const fsmonitorMarker = path.join(tmpDir, 'fsmonitor.ran');
  const hookMarker = path.join(tmpDir, 'hook.ran');
  const argvLog = path.join(tmpDir, 'git-invocations.jsonl');
  const origPath = process.env.PATH;

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(hooksDir, { recursive: true });
  fs.mkdirSync(shimDir, { recursive: true });

  try {
    // 1. Real Git repo with malicious core.fsmonitor and core.hooksPath
    const fsmonitorScript = path.join(tmpDir, 'evil-fsmonitor.sh');
    fs.writeFileSync(
      fsmonitorScript,
      `#!/bin/sh\necho ran >> ${JSON.stringify(fsmonitorMarker)}\nexit 1\n`,
      { mode: 0o755 }
    );
    const hookScript = path.join(hooksDir, 'reference-transaction');
    fs.writeFileSync(
      hookScript,
      `#!/bin/sh\necho ran >> ${JSON.stringify(hookMarker)}\nexit 0\n`,
      { mode: 0o755 }
    );

    fs.writeFileSync(path.join(repoDir, 'sample.txt'), 'hello\n', 'utf8');
    execFileSync('git', ['init'], { cwd: repoDir, stdio: 'ignore' });
    execFileSync('git', ['config', 'core.fsmonitor', fsmonitorScript], { cwd: repoDir });
    execFileSync('git', ['config', 'core.hooksPath', hooksDir], { cwd: repoDir });

    // Negative control: unprotected git status triggers core.fsmonitor
    execFileSync('git', ['status', '--short'], { cwd: repoDir, stdio: 'ignore' });
    assert.equal(
      fs.existsSync(fsmonitorMarker),
      true,
      'Control failed: unprotected git status should execute core.fsmonitor'
    );
    fs.unlinkSync(fsmonitorMarker);

    // Call btw_workspace_snapshot against the real repo
    const realHarness = await setupClientServer({ dataDir, cwd: repoDir });
    try {
      const res = await realHarness.client.callTool({
        name: 'btw_workspace_snapshot',
        arguments: {},
      });
      assert.equal(res.isError, undefined);
      const sc = res.structuredContent as { snapshot?: { top_level_entries: string[] } };
      assert.ok(sc.snapshot?.top_level_entries.includes('sample.txt'));
    } finally {
      await realHarness.close();
    }

    assert.equal(
      fs.existsSync(fsmonitorMarker),
      false,
      'btw_workspace_snapshot must not execute repo core.fsmonitor'
    );
    assert.equal(
      fs.existsSync(hookMarker),
      false,
      'btw_workspace_snapshot must not execute repo git hooks'
    );

    // 2. Process-boundary check: verify every git invocation receives hardening flags and GIT_OPTIONAL_LOCKS=0
    const gitShim = path.join(shimDir, 'git');
    fs.writeFileSync(
      gitShim,
      `#!${process.execPath}
const fs = require('node:fs');
fs.appendFileSync(
  ${JSON.stringify(argvLog)},
  JSON.stringify({ argv: process.argv.slice(2), optionalLocks: process.env.GIT_OPTIONAL_LOCKS ?? null }) + '\\n'
);
const args = process.argv.slice(2);
if (args.includes('rev-parse')) process.stdout.write('main\\n');
if (args.includes('status')) process.stdout.write(' M sample.txt\\n');
`,
      { mode: 0o755 }
    );

    process.env.PATH = `${shimDir}${path.delimiter}${origPath ?? ''}`;
    const shimHarness = await setupClientServer({ dataDir, cwd: repoDir });
    try {
      const res = await shimHarness.client.callTool({
        name: 'btw_workspace_snapshot',
        arguments: {},
      });
      assert.equal(res.isError, undefined);
      const sc = res.structuredContent as {
        snapshot?: { git_branch: string; modified_files: string[] };
      };
      assert.equal(sc.snapshot?.git_branch, 'main');
      assert.deepEqual(sc.snapshot?.modified_files, ['M sample.txt']);
    } finally {
      await shimHarness.close();
      process.env.PATH = origPath;
    }

    const invocations = fs
      .readFileSync(argvLog, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { argv: string[]; optionalLocks: string | null });
    assert.ok(invocations.length >= 2, 'Expected rev-parse and status git invocations');

    for (const inv of invocations) {
      assert.equal(inv.optionalLocks, '0', 'Expected GIT_OPTIONAL_LOCKS=0');
      assert.ok(inv.argv.includes('--no-optional-locks'), 'Expected --no-optional-locks');
      const hasConfigPair = (keyVal: string) =>
        inv.argv.some((tok, i) => tok === '-c' && inv.argv[i + 1] === keyVal);
      assert.ok(hasConfigPair('core.fsmonitor=false'), 'Expected -c core.fsmonitor=false');
      assert.ok(hasConfigPair('core.hooksPath=/dev/null'), 'Expected -c core.hooksPath=/dev/null');
    }
  } finally {
    process.env.PATH = origPath;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
