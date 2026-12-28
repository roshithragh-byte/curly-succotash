import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { assembleContextBudget } from '../../src/context/budget.ts';
import { PathSafetyError, readSafeFileExcerpt } from '../../src/context/path-safety.ts';
import { collectWorkspaceSnapshot } from '../../src/context/snapshot.ts';
import { createBtwServer } from '../../src/server.ts';
import { createBtwUiController } from '../../src/ui/state.ts';

test('AC-P2-01: typed context preview shows source labels and unselected items are never transmitted', async () => {
  let capturedArgs: Record<string, unknown> = {};
  const ctrl = createBtwUiController({
    callServerTool: async ({ name, arguments: args }) => {
      if (name === 'btw_ask') {
        capturedArgs = args;
        return { structuredContent: { answer: 'ok' } };
      }
      return {};
    },
    sendMessage: async () => {},
  });

  ctrl.setManualContext('Manual snippet with nvapi-SecretKey123456');
  ctrl.addContextItem({
    id: 'snap-1',
    type: 'workspace_snapshot',
    label: 'Workspace snapshot',
    content: '{"git_branch":"main"}',
    selected: true,
  });
  ctrl.addContextItem({
    id: 'log-1',
    type: 'log_snippet',
    label: 'Build log',
    content: 'DO_NOT_SEND_UNSELECTED',
    selected: true,
  });

  ctrl.toggleContextItem('log-1');
  const preview = ctrl.getContextPreview();
  assert.equal(preview.includedSources.length, 2);
  assert.equal(preview.includedSources[0].label, 'Manual snippet');
  assert.equal(preview.includedSources[1].label, 'Workspace snapshot');
  assert.equal(preview.redactedCount, 1);
  assert.equal(preview.formattedText.includes('DO_NOT_SEND_UNSELECTED'), false);
  assert.equal(preview.formattedText.includes('SecretKey123456'), false);

  await ctrl.sendQuestion({ question: 'Analyze' });
  const sentItems = capturedArgs.contextItems as Array<{ id: string }>;
  assert.equal(sentItems.length, 2);
  assert.equal(sentItems.some((i) => i.id === 'log-1'), false);
});

test('AC-P2-02: redacts expanded secret patterns and strips ANSI control characters', () => {
  const result = assembleContextBudget([
    {
      id: 'log-1',
      type: 'log_snippet',
      label: 'CI log',
      content:
        '\u001b[31mError\u001b[0m ghp_1234567890abcdefghij AIzaSyDummyKey1234567890123 AKIAIOSFODNN7EXAMPLE',
      selected: true,
    },
  ]);

  assert.equal(result.redactedCount, 3);
  assert.equal(result.formattedText.includes('\u001b['), false);
  assert.equal(result.formattedText.includes('ghp_1234567890'), false);
  assert.equal(result.formattedText.includes('AIzaSyDummyKey'), false);
  assert.equal(result.formattedText.includes('AKIAIOSFODNN7EXAMPLE'), false);
  assert.ok(result.formattedText.includes('[REDACTED_GITHUB_TOKEN]'));
  assert.ok(result.formattedText.includes('[REDACTED_GOOGLE_KEY]'));
  assert.ok(result.formattedText.includes('[REDACTED_AWS_KEY]'));
});

test('AC-P2-03: path safety rejects traversal, escaping symlinks, credential files, and binary files', async () => {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-p2-path-'));
  const rootDir = path.join(baseDir, 'repo');
  const outsideDir = path.join(baseDir, 'outside');
  fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, '.git'), { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  try {
    fs.writeFileSync(path.join(rootDir, 'src', 'index.ts'), 'line1\nline2\nline3\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, '.env'), 'SECRET=123', 'utf8');
    fs.writeFileSync(path.join(rootDir, '.env.production'), 'SECRET=456', 'utf8');
    fs.writeFileSync(path.join(rootDir, 'private.key'), 'KEY', 'utf8');
    fs.writeFileSync(path.join(rootDir, '.git', 'config'), '[core]', 'utf8');
    fs.writeFileSync(path.join(rootDir, 'bin.dat'), Buffer.from([0x00, 0x01, 0x02]));
    fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'OUTSIDE', 'utf8');
    fs.symlinkSync(path.join(outsideDir, 'secret.txt'), path.join(rootDir, 'escape-link.txt'));

    // Valid bounded excerpt
    const ok = readSafeFileExcerpt(rootDir, 'src/index.ts', { startLine: 2, endLine: 3 });
    assert.equal(ok.type, 'file_excerpt');
    assert.equal(ok.label, 'File: src/index.ts (L2-L3)');
    assert.equal(ok.content, 'line2\nline3');

    // Traversal & absolute
    assert.throws(
      () => readSafeFileExcerpt(rootDir, '../outside/secret.txt'),
      (e: unknown) => e instanceof PathSafetyError && e.code === 'path_traversal'
    );
    assert.throws(
      () => readSafeFileExcerpt(rootDir, path.join(outsideDir, 'secret.txt')),
      (e: unknown) => e instanceof PathSafetyError && e.code === 'path_traversal'
    );

    // Escaping symlink
    assert.throws(
      () => readSafeFileExcerpt(rootDir, 'escape-link.txt'),
      (e: unknown) => e instanceof PathSafetyError && e.code === 'path_traversal'
    );

    // Credential files
    for (const credFile of ['.env', '.env.production', 'private.key', '.git/config']) {
      assert.throws(
        () => readSafeFileExcerpt(rootDir, credFile),
        (e: unknown) => e instanceof PathSafetyError && e.code === 'excluded_credential_file'
      );
    }

    // Binary file
    assert.throws(
      () => readSafeFileExcerpt(rootDir, 'bin.dat'),
      (e: unknown) => e instanceof PathSafetyError && e.code === 'unsafe_file'
    );

    // Snapshot excludes credential files from top_level_entries
    const snap = await collectWorkspaceSnapshot(rootDir, async () => '');
    assert.equal(snap.top_level_entries.includes('.env'), false);
    assert.equal(snap.top_level_entries.includes('private.key'), false);
    assert.ok(snap.top_level_entries.includes('src'));

    // MCP btw_read_file_excerpt rejects unsafe path fail-closed
    const server = createBtwServer({ dataDir: path.join(baseDir, 'data'), cwd: rootDir, env: {} });
    const client = new Client({ name: 'btw-p2-client', version: '1.0.0' });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const bad = await client.callTool({
        name: 'btw_read_file_excerpt',
        arguments: { path: '../outside/secret.txt' },
      });
      assert.equal(bad.isError, true);
      const badSc = bad.structuredContent as {
        error?: string;
        normalizedError?: { provider?: string };
      };
      assert.equal(badSc.error, 'invalid_request');
      assert.equal(badSc.normalizedError?.provider, undefined);
    } finally {
      await Promise.all([client.close(), server.close()]);
    }
  } finally {
    fs.rmSync(baseDir, { recursive: true, force: true });
  }
});

test('AC-P2-04: assembleContextBudget truncates deterministically within UTF-8 byte budget', () => {
  const result = assembleContextBudget(
    [
      {
        id: 'm1',
        type: 'manual',
        label: 'Large note',
        content: '😀'.repeat(100), // 400 bytes of 4-byte UTF-8 chars
        selected: true,
      },
    ],
    140
  );

  assert.equal(result.truncated, true);
  assert.ok(result.totalBytes <= 140);
  assert.ok(result.formattedText.includes('[TRUNCATED: context budget reached]'));
  assert.equal(result.formattedText.includes('\uFFFD'), false);
});

test('Phase 5 regression: btw_ask redacts mixed manual and snapshot contextItems in serialized outbound request body', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-outbound-'));
  let serializedBody = '';

  const spyFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    serializedBody = String(init?.body ?? '');
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'Reviewed safely.' } }] }),
      { status: 200 }
    );
  }) as unknown as typeof fetch;

  const server = createBtwServer({
    dataDir: tmpDir,
    fetchImpl: spyFetch,
    env: { NVIDIA_API_KEY: 'nvapi-EnvTestKey987654' },
  });
  const client = new Client({ name: 'btw-outbound-client', version: '1.0.0' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);

  try {
    const res = await client.callTool({
      name: 'btw_ask',
      arguments: {
        question: 'Inspect this context',
        contextItems: [
          {
            id: 'manual',
            type: 'manual',
            label: 'Manual snippet',
            content: 'Synthetic marker nvapi-FakeTestKey12345',
            selected: true,
          },
          {
            id: 'workspace_snapshot',
            type: 'workspace_snapshot',
            label: 'Workspace snapshot',
            content: JSON.stringify({ git_branch: 'main', modified_files: [] }),
            selected: true,
          },
        ],
      },
    });
    assert.equal(res.isError, undefined);
    assert.ok(serializedBody.includes('[REDACTED_NVIDIA_KEY]'));
    assert.equal(serializedBody.includes('FakeTestKey12345'), false);
    assert.ok(serializedBody.includes('Workspace snapshot'));
  } finally {
    await Promise.all([client.close(), server.close()]);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('F-01 regression: createBtwUiController -> btw_ask -> fetchImpl excludes unchecked manual context and includes selected context in serialized HTTP body', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-f01-'));
  const capturedBodies: string[] = [];

  const spyFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    capturedBodies.push(typeof init?.body === 'string' ? init.body : String(init?.body ?? ''));
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'Provider OK.' } }] }),
      { status: 200 }
    );
  }) as unknown as typeof fetch;

  const server = createBtwServer({
    dataDir: tmpDir,
    fetchImpl: spyFetch,
    env: { NVIDIA_API_KEY: 'nvapi-F01TestKey987654' },
  });
  const client = new Client({ name: 'btw-f01-client', version: '1.0.0' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);

  const ctrl = createBtwUiController({
    callServerTool: (params) =>
      client.callTool(params) as Promise<import('../../src/ui/state.ts').ToolCallResult>,
    sendMessage: async () => {},
  });

  const uncheckedMarker = 'F01_UNCHECKED_MANUAL_SECRET_7f92';
  const selectedManualMarker = 'F01_SELECTED_MANUAL_CONTEXT_31ac';
  const selectedWorkspaceMarker = 'F01_SELECTED_WORKSPACE_CONTEXT_9c4e';

  try {
    // Scenario A: unchecked manual context (even if legacy params.context is passed)
    ctrl.setManualContext(uncheckedMarker);
    ctrl.toggleContextItem('manual');
    const resA = await ctrl.sendQuestion({
      question: 'Scenario A question',
      context: uncheckedMarker,
    });
    assert.equal(resA.ok, true);
    assert.equal(capturedBodies.length, 1);
    const bodyA = capturedBodies[0];
    const parsedA = JSON.parse(bodyA) as { messages?: Array<{ role: string; content: string }> };
    assert.ok(Array.isArray(parsedA.messages));
    assert.equal(bodyA.includes(uncheckedMarker), false);

    // Scenario B: selected manual context
    ctrl.setManualContext(selectedManualMarker);
    ctrl.toggleContextItem('manual');
    const resB = await ctrl.sendQuestion({
      question: 'Scenario B question',
      context: selectedManualMarker,
    });
    assert.equal(resB.ok, true);
    assert.equal(capturedBodies.length, 2);
    const bodyB = capturedBodies[1];
    const parsedB = JSON.parse(bodyB) as { messages?: Array<{ role: string; content: string }> };
    assert.ok(bodyB.includes(selectedManualMarker));
    const lastUserB = parsedB.messages?.filter((m) => m.role === 'user').at(-1);
    assert.ok(lastUserB?.content.includes('<untrusted_context>'));
    assert.ok(lastUserB?.content.includes(selectedManualMarker));

    // Scenario C: unchecked manual context alongside selected workspace snapshot
    ctrl.setManualContext(uncheckedMarker);
    ctrl.toggleContextItem('manual');
    ctrl.addContextItem({
      id: 'workspace_snapshot',
      type: 'workspace_snapshot',
      label: 'Workspace snapshot',
      content: JSON.stringify({ git_branch: selectedWorkspaceMarker, modified_files: [] }),
      selected: true,
    });
    const resC = await ctrl.sendQuestion({
      question: 'Scenario C question',
      context: uncheckedMarker,
    });
    assert.equal(resC.ok, true);
    assert.equal(capturedBodies.length, 3);
    const bodyC = capturedBodies[2];
    const parsedC = JSON.parse(bodyC) as { messages?: Array<{ role: string; content: string }> };
    assert.ok(Array.isArray(parsedC.messages));
    assert.equal(bodyC.includes(uncheckedMarker), false);
    assert.ok(bodyC.includes(selectedWorkspaceMarker));
  } finally {
    await Promise.all([client.close(), server.close()]);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('F-02 regression: lastFailedRequest and retry never reintroduce unchecked, removed, historical, or ambiguous context into serialized HTTP body', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-f02-'));
  const capturedBodies: string[] = [];
  let failNextWith500 = false;

  const spyFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    capturedBodies.push(typeof init?.body === 'string' ? init.body : String(init?.body ?? ''));
    if (failNextWith500) {
      failNextWith500 = false;
      return new Response(JSON.stringify({ error: { message: 'Temporary 500' } }), { status: 500 });
    }
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'Provider OK.' } }] }),
      { status: 200 }
    );
  }) as unknown as typeof fetch;

  const server = createBtwServer({
    dataDir: tmpDir,
    fetchImpl: spyFetch,
    env: { NVIDIA_API_KEY: 'nvapi-F02TestKey987654' },
  });
  const client = new Client({ name: 'btw-f02-client', version: '1.0.0' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);

  const makeCtrl = (overrideCall?: (params: { name: string; arguments: Record<string, unknown> }) => Promise<import('../../src/ui/state.ts').ToolCallResult>) =>
    createBtwUiController({
      callServerTool:
        overrideCall ??
        ((params) =>
          client.callTool(params) as Promise<import('../../src/ui/state.ts').ToolCallResult>),
      sendMessage: async () => {},
    });

  const uncheckedMarker = 'F02_UNCHECKED_CONTEXT_SECRET_a19d';
  const historicalMarker = 'F02_HISTORICAL_LEGACY_SECRET_b28e';
  const selectedMarker = 'F02_SELECTED_CONTEXT_c37f';
  const ambiguousMarker = 'F02_AMBIGUOUS_SELECTION_d46a';

  try {
    // 1. Triggering sequence A (HTTP 500 retryable error):
    //    manual unchecked + legacy params.context -> fail -> remove manual item -> retry
    const ctrlA = makeCtrl();
    ctrlA.setManualContext(uncheckedMarker);
    ctrlA.toggleContextItem('manual');
    failNextWith500 = true;
    const failA = await ctrlA.sendQuestion({ question: 'F02 Q1', context: uncheckedMarker });
    assert.equal(failA.ok, false);
    assert.ok(ctrlA.state.lastFailedRequest);
    assert.equal(capturedBodies.at(-1)?.includes(uncheckedMarker), false);

    // Removing all contextItems must NOT allow stale lastFailedRequest.context to re-enter
    ctrlA.removeContextItem('manual');
    assert.equal(ctrlA.state.contextItems.length, 0);
    await ctrlA.retryLastRequest();
    const bodyA = capturedBodies.at(-1) ?? '';
    assert.equal(bodyA.includes(uncheckedMarker), false);

    // 2. Triggering sequence B (transport exception catch branch):
    //    manual unchecked + legacy params.context -> throw -> remove manual item -> retry
    let throwOnce = true;
    const ctrlB = makeCtrl(async (params) => {
      if (throwOnce) {
        throwOnce = false;
        throw new Error('Synthetic transport drop');
      }
      return client.callTool(params) as Promise<import('../../src/ui/state.ts').ToolCallResult>;
    });
    ctrlB.setManualContext(uncheckedMarker);
    ctrlB.toggleContextItem('manual');
    const failB = await ctrlB.sendQuestion({ question: 'F02 Q2', context: uncheckedMarker });
    assert.equal(failB.ok, false);
    assert.ok(ctrlB.state.lastFailedRequest);
    ctrlB.removeContextItem('manual');
    await ctrlB.retryLastRequest();
    const bodyB = capturedBodies.at(-1) ?? '';
    assert.equal(bodyB.includes(uncheckedMarker), false);

    // 3. No implicit restoration of historical legacy params.context on retry
    const ctrlC = makeCtrl();
    failNextWith500 = true;
    await ctrlC.sendQuestion({ question: 'F02 Q3', context: historicalMarker });
    assert.ok(ctrlC.state.lastFailedRequest);
    await ctrlC.retryLastRequest();
    const bodyC = capturedBodies.at(-1) ?? '';
    assert.equal(bodyC.includes(historicalMarker), false);

    // 4. Deselecting previously selected manual context before retry excludes it;
    //    legitimately selected context remains wrapped in <untrusted_context>
    const ctrlD = makeCtrl();
    ctrlD.setManualContext(uncheckedMarker);
    failNextWith500 = true;
    await ctrlD.sendQuestion({ question: 'F02 Q4' });
    ctrlD.toggleContextItem('manual');
    ctrlD.addContextItem({
      id: 'workspace_snapshot',
      type: 'workspace_snapshot',
      label: 'Workspace snapshot',
      content: JSON.stringify({ git_branch: selectedMarker, modified_files: [] }),
      selected: true,
    });
    await ctrlD.retryLastRequest();
    const bodyD = capturedBodies.at(-1) ?? '';
    assert.equal(bodyD.includes(uncheckedMarker), false);
    assert.ok(bodyD.includes(selectedMarker));
    const parsedD = JSON.parse(bodyD) as { messages?: Array<{ role: string; content: string }> };
    const lastUserD = parsedD.messages?.filter((m) => m.role === 'user').at(-1);
    assert.ok(lastUserD?.content.includes('<untrusted_context>'));

    // 5. Failed request without context does not acquire historical context;
    //    repeated failures/retries do not accumulate stale context
    ctrlD.removeContextItem('manual');
    ctrlD.removeContextItem('workspace_snapshot');
    failNextWith500 = true;
    await ctrlD.sendQuestion({ question: 'F02 Q5' });
    failNextWith500 = true;
    await ctrlD.retryLastRequest();
    await ctrlD.retryLastRequest();
    const bodyE = capturedBodies.at(-1) ?? '';
    assert.equal(bodyE.includes(uncheckedMarker), false);
    assert.equal(bodyE.includes(historicalMarker), false);
    assert.equal(bodyE.includes(selectedMarker), false);

    // 6. Ambiguous/missing selection state fails closed in both preview and serialized HTTP body
    const ctrlAmbiguous = makeCtrl();
    ctrlAmbiguous.state.contextItems.push({
      id: 'ambig-1',
      type: 'manual',
      label: 'Ambiguous item',
      content: ambiguousMarker,
      selected: undefined,
    });
    const previewAmbig = ctrlAmbiguous.getContextPreview();
    assert.equal(previewAmbig.formattedText.includes(ambiguousMarker), false);
    await ctrlAmbiguous.sendQuestion({ question: 'F02 Q6' });
    const bodyAmbig = capturedBodies.at(-1) ?? '';
    assert.equal(bodyAmbig.includes(ambiguousMarker), false);

    // 7. Separate controller instances do not inherit one another's context or failed request
    const ctrlOther = makeCtrl();
    assert.equal(ctrlOther.state.contextItems.length, 0);
    assert.equal(ctrlOther.state.lastFailedRequest, null);
    await ctrlOther.sendQuestion({ question: 'F02 Q7' });
    const bodyOther = capturedBodies.at(-1) ?? '';
    assert.equal(bodyOther.includes(uncheckedMarker), false);
    assert.equal(bodyOther.includes(historicalMarker), false);
    assert.equal(bodyOther.includes(selectedMarker), false);
    assert.equal(bodyOther.includes(ambiguousMarker), false);
  } finally {
    await Promise.all([client.close(), server.close()]);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Review CRITICAL C2 regression: assembleContextBudget excludes selected: undefined (fail-closed)', () => {
  const result = assembleContextBudget([
    {
      id: 'undef-1',
      type: 'manual',
      label: 'Ambiguous omitted selected',
      content: 'MUST_NOT_LEAK_WHEN_SELECTED_OMITTED',
    },
    {
      id: 'explicit-1',
      type: 'manual',
      label: 'Explicitly selected',
      content: 'SAFE_INCLUDED_CONTEXT',
      selected: true,
    },
  ]);

  assert.equal(result.includedSources.length, 1);
  assert.equal(result.includedSources[0].id, 'explicit-1');
  assert.equal(result.formattedText.includes('MUST_NOT_LEAK_WHEN_SELECTED_OMITTED'), false);
  assert.ok(result.formattedText.includes('SAFE_INCLUDED_CONTEXT'));
});

test('P1-01 regression: collectWorkspaceSnapshot excludes credential paths from modified_files without dropping normal files', async () => {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-p101-'));
  try {
    fs.writeFileSync(path.join(baseDir, 'README.md'), 'hi\n', 'utf8');
    fs.writeFileSync(path.join(baseDir, '.env'), 'SECRET=1\n', 'utf8');
    fs.writeFileSync(path.join(baseDir, 'server.key'), 'KEY\n', 'utf8');

    const dirtyLines = [
      // Trimmed leading space on first line (matches runReadOnlyCmd stdout.trim())
      'M .env',
      '?? .env.local',
      ' M config/private.key',
      'A  certs/server.pem',
      'M  .git/config',
      '?? .ssh/id_ed25519',
      'M  credentials.json',
      '?? secrets.json',
      '?? service-account.json',
      'M  .npmrc',
      '?? "dir with spaces/.env.production"',
      'R  .env -> notes/renamed.txt',
      'R  notes/old.txt -> config/server.key',
      // 3 extra excluded entries to ensure filtering happens before slice(0, 15)
      '?? .env.staging',
      '?? .env.dev',
      '?? keys/app.p12',
      // Ordinary modified files that must remain visible
      ' M plugin/src/server.ts',
      '?? plugin/src/ui/state.ts',
      'R  old.ts -> src/new.ts',
    ];

    const snap = await collectWorkspaceSnapshot(baseDir, async (_cmd, args) => {
      if (args.includes('rev-parse')) return 'publication/axiom-v1';
      if (args.includes('status')) return dirtyLines.join('\n');
      return '';
    });

    assert.deepEqual(Object.keys(snap).sort(), [
      'cwd',
      'cwd_host_verified',
      'cwd_provenance',
      'git_branch',
      'modified_files',
      'top_level_entries',
    ]);
    assert.equal(snap.cwd_provenance, 'unknown');
    assert.equal(snap.cwd_host_verified, false);
    assert.equal(snap.git_branch, 'publication/axiom-v1');
    assert.deepEqual(snap.modified_files, [
      ' M plugin/src/server.ts',
      '?? plugin/src/ui/state.ts',
      'R  old.ts -> src/new.ts',
    ]);
    assert.equal(snap.top_level_entries.includes('.env'), false);
    assert.equal(snap.top_level_entries.includes('server.key'), false);
    assert.ok(snap.top_level_entries.includes('README.md'));
  } finally {
    fs.rmSync(baseDir, { recursive: true, force: true });
  }
});
