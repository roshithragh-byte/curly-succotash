import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  CredentialConfigError,
  readStoredNvidiaApiKey,
  readStoredProviderApiKey,
  writeStoredNvidiaApiKey,
  writeStoredProviderApiKey,
} from '../../src/config/credentials.ts';
import { createBtwServer } from '../../src/server.ts';

test('AC-P1C-01: atomic write enforces 0o600 on new and existing config.json and cleans up temp files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-cred-'));
  const configPath = path.join(tmpDir, 'config.json');
  try {
    // Existing valid 0o600 file (insecure 0o644 configs fail closed — see P1 regression test)
    fs.writeFileSync(configPath, JSON.stringify({ nvidiaApiKey: 'nvapi-old-123456' }), {
      mode: 0o600,
    });
    fs.chmodSync(configPath, 0o600);
    const oldInode = fs.statSync(configPath).ino;

    writeStoredNvidiaApiKey(tmpDir, configPath, 'nvapi-new-123456');
    const newStat = fs.statSync(configPath);
    assert.equal(newStat.mode & 0o777, 0o600);
    assert.notEqual(newStat.ino, oldInode);
    assert.equal(readStoredNvidiaApiKey(tmpDir, configPath), 'nvapi-new-123456');

    // Interrupted write (rename failure) cleans up temp file and preserves prior valid config
    assert.throws(
      () =>
        writeStoredNvidiaApiKey(tmpDir, configPath, 'nvapi-fail-123456', {
          injectRenameFailureForTest: true,
        }),
      (err: unknown) => err instanceof CredentialConfigError && err.code === 'invalid_configuration'
    );
    const remainingFiles = fs.readdirSync(tmpDir);
    assert.deepEqual(remainingFiles, ['config.json']);
    assert.equal(readStoredNvidiaApiKey(tmpDir, configPath), 'nvapi-new-123456');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('AC-P1C-02: symlinked dataDir and symlinked config.json both fail closed without touching targets', () => {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-sym-'));
  try {
    // 1. Symlinked dataDir
    const realTargetDir = path.join(baseDir, 'real-dir');
    fs.mkdirSync(realTargetDir, { recursive: true });
    const targetInsideDir = path.join(realTargetDir, 'config.json');
    fs.writeFileSync(targetInsideDir, '{"nvidiaApiKey":"nvapi-target-1234"}', 'utf8');
    const dirTargetBefore = fs.readFileSync(targetInsideDir, 'utf8');

    const linkDataDir = path.join(baseDir, 'link-dir');
    fs.symlinkSync(realTargetDir, linkDataDir);
    const configUnderLinkDir = path.join(linkDataDir, 'config.json');

    assert.throws(
      () => readStoredNvidiaApiKey(linkDataDir, configUnderLinkDir),
      (err: unknown) => err instanceof CredentialConfigError && err.code === 'invalid_configuration'
    );
    assert.throws(
      () => writeStoredNvidiaApiKey(linkDataDir, configUnderLinkDir, 'nvapi-evil-123456'),
      (err: unknown) => err instanceof CredentialConfigError && err.code === 'invalid_configuration'
    );
    assert.equal(fs.readFileSync(targetInsideDir, 'utf8'), dirTargetBefore);

    // 2. Symlinked config.json
    const dataDir = path.join(baseDir, 'data-dir');
    fs.mkdirSync(dataDir, { recursive: true });
    const outsideTarget = path.join(baseDir, 'outside-secret.txt');
    fs.writeFileSync(outsideTarget, 'DO_NOT_OVERWRITE', 'utf8');
    const outsideMtimeBefore = fs.statSync(outsideTarget).mtimeMs;

    const symlinkConfig = path.join(dataDir, 'config.json');
    fs.symlinkSync(outsideTarget, symlinkConfig);

    assert.throws(
      () => readStoredNvidiaApiKey(dataDir, symlinkConfig),
      (err: unknown) => err instanceof CredentialConfigError && err.code === 'invalid_configuration'
    );
    assert.throws(
      () => writeStoredNvidiaApiKey(dataDir, symlinkConfig, 'nvapi-evil-123456'),
      (err: unknown) => err instanceof CredentialConfigError && err.code === 'invalid_configuration'
    );
    assert.equal(fs.readFileSync(outsideTarget, 'utf8'), 'DO_NOT_OVERWRITE');
    assert.equal(fs.statSync(outsideTarget).mtimeMs, outsideMtimeBefore);
  } finally {
    fs.rmSync(baseDir, { recursive: true, force: true });
  }
});

test('AC-P1C-03: malformed config.json fails closed with invalid_configuration without overwriting', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-malformed-'));
  const configPath = path.join(tmpDir, 'config.json');
  try {
    fs.writeFileSync(configPath, '{broken-json', 'utf8');

    assert.throws(
      () => readStoredNvidiaApiKey(tmpDir, configPath),
      (err: unknown) => err instanceof CredentialConfigError && err.code === 'invalid_configuration'
    );
    assert.equal(fs.readFileSync(configPath, 'utf8'), '{broken-json');

    // Also verify via MCP btw_ask
    const server = createBtwServer({ dataDir: tmpDir, env: {} });
    const client = new Client({ name: 'btw-cred-client', version: '1.0.0' });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const res = await client.callTool({
        name: 'btw_ask',
        arguments: { question: 'Hello' },
      });
      assert.equal(res.isError, true);
      assert.equal((res.structuredContent as { error?: string }).error, 'invalid_configuration');
      assert.equal(fs.readFileSync(configPath, 'utf8'), '{broken-json');
    } finally {
      await Promise.all([client.close(), server.close()]);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('AC-P1C-04: btw_set_key rejects invalid keys and btw_ask redacts secrets in upstream errors', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-keyval-'));
  const secretLeakFetch = (async () =>
    new Response(
      JSON.stringify({
        error: { message: 'Invalid Bearer nvapi-SyntheticSecret123456789' },
      }),
      { status: 401 }
    )) as unknown as typeof fetch;

  const server = createBtwServer({
    dataDir: tmpDir,
    fetchImpl: secretLeakFetch,
    env: { NVIDIA_API_KEY: 'nvapi-SyntheticSecret123456789' },
  });
  const client = new Client({ name: 'btw-keyval-client', version: '1.0.0' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);

  try {
    const badWhitespace = await client.callTool({
      name: 'btw_set_key',
      arguments: { apiKey: '   ' },
    });
    assert.equal(badWhitespace.isError, true);
    assert.equal((badWhitespace.structuredContent as { error?: string }).error, 'invalid_api_key');

    const badNewline = await client.callTool({
      name: 'btw_set_key',
      arguments: { apiKey: 'nvapi-12345\ninjected' },
    });
    assert.equal(badNewline.isError, true);
    assert.equal((badNewline.structuredContent as { error?: string }).error, 'invalid_api_key');

    const askErr = await client.callTool({
      name: 'btw_ask',
      arguments: { question: 'Test redaction' },
    });
    assert.equal(askErr.isError, true);
    const msg = (askErr.structuredContent as { message?: string }).message ?? '';
    assert.equal(msg.includes('SyntheticSecret123456789'), false);
    assert.ok(msg.includes('[REDACTED'));
  } finally {
    await Promise.all([client.close(), server.close()]);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P1R-05 & P1R-03: readStoredNvidiaApiKey rejects 0o644 without mutating permissions and open_btw surfaces safe configError', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-perm-'));
  const configPath = path.join(tmpDir, 'config.json');
  try {
    fs.writeFileSync(configPath, JSON.stringify({ nvidiaApiKey: 'nvapi-SecretShouldNotLeak' }), {
      mode: 0o644,
    });
    fs.chmodSync(configPath, 0o644);

    assert.throws(
      () => readStoredNvidiaApiKey(tmpDir, configPath),
      (err: unknown) => err instanceof CredentialConfigError && err.code === 'invalid_configuration'
    );
    // Must not silently mutate permissions during read-only check
    assert.equal(fs.statSync(configPath).mode & 0o777, 0o644);

    const server = createBtwServer({ dataDir: tmpDir, env: {} });
    const client = new Client({ name: 'btw-perm-client', version: '1.0.0' });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const openRes = await client.callTool({ name: 'open_btw', arguments: {} });
      const sc = openRes.structuredContent as {
        hasApiKey?: boolean;
        configError?: string;
      };
      assert.equal(sc.hasApiKey, false);
      assert.ok(sc.configError && sc.configError.includes('0600'));
      assert.equal(sc.configError?.includes('SecretShouldNotLeak'), false);
      assert.equal(sc.configError?.includes(tmpDir), false);
    } finally {
      await Promise.all([client.close(), server.close()]);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P1 regression: writeStoredProviderApiKey fails closed on malformed or insecure config and preserves other provider keys', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-write-fc-'));
  const configPath = path.join(tmpDir, 'config.json');
  try {
    // 1. Malformed existing JSON fails closed without overwriting or leaking contents
    const malformed = '{corrupt-secret-marker-12345';
    fs.writeFileSync(configPath, malformed, { mode: 0o600 });
    fs.chmodSync(configPath, 0o600);
    assert.throws(
      () => writeStoredProviderApiKey(tmpDir, configPath, 'sk-or-new-key-12345', 'openrouter'),
      (err: unknown) =>
        err instanceof CredentialConfigError &&
        err.code === 'invalid_configuration' &&
        !err.message.includes('corrupt-secret-marker-12345')
    );
    assert.equal(fs.readFileSync(configPath, 'utf8'), malformed);

    // 2. Insecure permissions (0o644) fail closed without mutating permissions or contents
    const validContent = JSON.stringify({
      nvidiaApiKey: 'nvapi-keep-me-123456',
      keys: { nvidia: 'nvapi-keep-me-123456', huggingface: 'hf_keep_me_123456' },
    });
    fs.writeFileSync(configPath, validContent, { mode: 0o644 });
    fs.chmodSync(configPath, 0o644);
    assert.throws(
      () => writeStoredProviderApiKey(tmpDir, configPath, 'sk-or-new-key-12345', 'openrouter'),
      (err: unknown) =>
        err instanceof CredentialConfigError &&
        err.code === 'invalid_configuration' &&
        !err.message.includes('nvapi-keep-me-123456')
    );
    assert.equal(fs.statSync(configPath).mode & 0o777, 0o644);
    assert.equal(fs.readFileSync(configPath, 'utf8'), validContent);

    // 3. Valid 0o600 config retains unrelated keys when updating one provider
    fs.chmodSync(configPath, 0o600);
    writeStoredProviderApiKey(tmpDir, configPath, 'sk-or-new-key-12345', 'openrouter');
    assert.equal(fs.statSync(configPath).mode & 0o777, 0o600);
    assert.equal(readStoredProviderApiKey(tmpDir, configPath, 'nvidia'), 'nvapi-keep-me-123456');
    assert.equal(readStoredProviderApiKey(tmpDir, configPath, 'huggingface'), 'hf_keep_me_123456');
    assert.equal(readStoredProviderApiKey(tmpDir, configPath, 'openrouter'), 'sk-or-new-key-12345');

    // 4. Updating nvidia retains openrouter and huggingface
    writeStoredProviderApiKey(tmpDir, configPath, 'nvapi-updated-999999', 'nvidia');
    assert.equal(readStoredProviderApiKey(tmpDir, configPath, 'nvidia'), 'nvapi-updated-999999');
    assert.equal(readStoredProviderApiKey(tmpDir, configPath, 'openrouter'), 'sk-or-new-key-12345');
    assert.equal(readStoredProviderApiKey(tmpDir, configPath, 'huggingface'), 'hf_keep_me_123456');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
