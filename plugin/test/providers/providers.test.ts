import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { SsrfPolicyError, validateProviderEndpoint } from '../../src/config/policy.ts';
import { createProviderRegistry } from '../../src/providers/registry.ts';
import { ProviderAdapterError } from '../../src/providers/types.ts';
import { createBtwServer } from '../../src/server.ts';

test('AC-P3-01: ProviderRegistry exposes nvidia, openrouter, and huggingface equally and rejects unknown', () => {
  const registry = createProviderRegistry();
  const ids = registry.list().map((a) => a.id).sort();
  assert.deepEqual(ids, ['huggingface', 'nvidia', 'openrouter']);

  for (const adapter of registry.list()) {
    assert.equal(typeof adapter.validateConfig, 'function');
    assert.equal(typeof adapter.listModels, 'function');
    assert.equal(typeof adapter.chat, 'function');
    assert.equal(typeof adapter.capabilities.modelDiscovery, 'boolean');
  }

  assert.throws(
    () => registry.get('unknown' as 'nvidia'),
    (e: unknown) =>
      e instanceof ProviderAdapterError &&
      e.normalized.code === 'unsupported_capability' &&
      e.normalized.provider === ('unknown' as unknown)
  );
});

test('AC-P3-02 & AC-P3-03: OpenRouter preserves model IDs, metadata, and usage while NVIDIA NIM remains intact', async () => {
  let capturedUrl = '';
  let capturedModel = '';

  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    if (capturedUrl.endsWith('/models') && capturedUrl.includes('openrouter.ai')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 'meta-llama/llama-3.3-70b-instruct:free',
              name: 'Llama 3.3 70B Free',
              context_length: 131072,
              architecture: { modality: 'text->text', input_modalities: ['text'] },
              supported_parameters: ['tools', 'temperature'],
            },
            {
              id: 'openai/gpt-4o-mini',
              name: 'GPT-4o Mini',
              context_length: 128000,
              architecture: { modality: 'text+image->text', input_modalities: ['text', 'image'] },
              supported_parameters: ['tools'],
            },
          ],
        }),
        { status: 200 }
      );
    }

    const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
    capturedModel = body.model ?? '';
    return new Response(
      JSON.stringify({
        model: capturedModel,
        choices: [{ message: { content: 'Adapter response' } }],
        usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
      }),
      { status: 200 }
    );
  }) as unknown as typeof fetch;

  const registry = createProviderRegistry(mockFetch);
  const or = registry.get('openrouter');
  const modelsRes = await or.listModels('sk-or-test-key');
  assert.equal(modelsRes.live, true);
  assert.equal(modelsRes.models[0].id, 'meta-llama/llama-3.3-70b-instruct:free');
  assert.equal(modelsRes.models[0].contextLength, 131072);
  assert.equal(modelsRes.models[0].capabilities?.tools, true);
  assert.equal(modelsRes.models[0].capabilitySource, 'provider_metadata');
  assert.equal(modelsRes.models[1].capabilities?.vision, true);

  const orChat = await or.chat(
    {
      requestId: 'or-1',
      model: 'meta-llama/llama-3.3-70b-instruct:free',
      messages: [{ role: 'user', content: 'hi' }],
      timeoutMs: 5000,
    },
    'sk-or-test-key'
  );
  assert.equal(orChat.provider, 'openrouter');
  assert.equal(orChat.model, 'meta-llama/llama-3.3-70b-instruct:free');
  assert.deepEqual(orChat.usage, { promptTokens: 12, completionTokens: 8, totalTokens: 20 });

  // NVIDIA NIM regression
  const nv = registry.get('nvidia');
  const nvChat = await nv.chat(
    {
      requestId: 'nv-1',
      model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      messages: [{ role: 'user', content: 'hi' }],
      timeoutMs: 5000,
    },
    'nvapi-test-key'
  );
  assert.equal(nvChat.provider, 'nvidia');
  assert.equal(nvChat.answer, 'Adapter response');
});

test('AC-P3-04: Hugging Face filters non-chat tasks and fails explicitly with unsupported_capability', async () => {
  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith('/models')) {
      return new Response(
        JSON.stringify({
          data: [
            { id: 'Qwen/Qwen2.5-72B-Instruct', pipeline_tag: 'text-generation' },
            { id: 'black-forest-labs/FLUX.1-dev', pipeline_tag: 'text-to-image' },
            { id: 'BAAI/bge-large-en-v1.5', pipeline_tag: 'feature-extraction' },
          ],
        }),
        { status: 200 }
      );
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
    if (body.model === 'custom/non-chat-model') {
      return new Response(
        JSON.stringify({ error: { message: 'Model is not a chat model' } }),
        { status: 400 }
      );
    }
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'HF reply' } }] }),
      { status: 200 }
    );
  }) as unknown as typeof fetch;

  const registry = createProviderRegistry(mockFetch);
  const hf = registry.get('huggingface');
  const discovered = await hf.listModels('hf_test_token');
  assert.equal(discovered.live, true);
  assert.deepEqual(
    discovered.models.map((m) => m.id),
    ['Qwen/Qwen2.5-72B-Instruct']
  );

  // Known non-chat model discovered above fails before fetch
  await assert.rejects(
    () =>
      hf.chat(
        {
          requestId: 'hf-bad-1',
          model: 'black-forest-labs/FLUX.1-dev',
          messages: [{ role: 'user', content: 'draw' }],
          timeoutMs: 5000,
        },
        'hf_test_token'
      ),
    (e: unknown) =>
      e instanceof ProviderAdapterError &&
      e.normalized.code === 'unsupported_capability' &&
      e.normalized.provider === 'huggingface' &&
      e.normalized.retryable === false
  );

  // Upstream task-unsupported error maps to unsupported_capability
  await assert.rejects(
    () =>
      hf.chat(
        {
          requestId: 'hf-bad-2',
          model: 'custom/non-chat-model',
          messages: [{ role: 'user', content: 'hi' }],
          timeoutMs: 5000,
        },
        'hf_test_token'
      ),
    (e: unknown) =>
      e instanceof ProviderAdapterError &&
      e.normalized.code === 'unsupported_capability' &&
      e.normalized.provider === 'huggingface' &&
      e.normalized.retryable === false
  );
});

test('AC-P3-05: no silent provider switching on missing key or failure, and per-provider keys persist safely', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-p3-'));
  let calledUrl = '';
  const mockFetch = (async (url: string | URL | Request) => {
    calledUrl = String(url);
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
      status: 200,
    });
  }) as unknown as typeof fetch;

  const server = createBtwServer({
    dataDir: tmpDir,
    fetchImpl: mockFetch,
    env: { NVIDIA_API_KEY: 'nvapi-only-nvidia' },
  });
  const client = new Client({ name: 'btw-p3-client', version: '1.0.0' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);

  try {
    // Asking openrouter without openrouter key must fail closed, never fall back to nvidia
    const noOrKey = await client.callTool({
      name: 'btw_ask',
      arguments: { question: 'hi', provider: 'openrouter' },
    });
    assert.equal(noOrKey.isError, true);
    assert.equal((noOrKey.structuredContent as { error?: string }).error, 'missing_api_key');
    assert.equal(calledUrl, '');

    // Save openrouter and huggingface keys
    await client.callTool({
      name: 'btw_set_key',
      arguments: { provider: 'openrouter', apiKey: 'sk-or-test-123456' },
    });
    await client.callTool({
      name: 'btw_set_key',
      arguments: { provider: 'huggingface', apiKey: 'hf_test_token_1234' },
    });

    const openRes = await client.callTool({ name: 'open_btw', arguments: {} });
    assert.deepEqual((openRes.structuredContent as { providerStatus?: unknown }).providerStatus, {
      nvidia: true,
      openrouter: true,
      huggingface: true,
    });

    const hfAsk = await client.callTool({
      name: 'btw_ask',
      arguments: { question: 'hi', provider: 'huggingface' },
    });
    assert.equal(hfAsk.isError, undefined);
    assert.ok(calledUrl.includes('router.huggingface.co'));
  } finally {
    await Promise.all([client.close(), server.close()]);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('AC-P3-06: validateProviderEndpoint blocks HTTP, credentials, private/loopback IPs, and non-allowlisted hosts', () => {
  assert.ok(validateProviderEndpoint('nvidia', 'https://integrate.api.nvidia.com/v1/models'));
  assert.ok(validateProviderEndpoint('openrouter', 'https://openrouter.ai/api/v1/models'));
  assert.ok(validateProviderEndpoint('huggingface', 'https://router.huggingface.co/v1/models'));

  const blocked = [
    'http://integrate.api.nvidia.com/v1/models',
    'https://user:pass@openrouter.ai/api/v1/models',
    'https://127.0.0.1/v1/models',
    'https://localhost/v1/models',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.1/v1/models',
    'https://192.168.1.10/v1/models',
    'https://[::1]/v1/models',
    'https://evil.example.com/v1/models',
  ];

  for (const url of blocked) {
    assert.throws(
      () => validateProviderEndpoint('openrouter', url),
      (e: unknown) => e instanceof SsrfPolicyError && e.code === 'ssrf_blocked',
      `Expected SSRF block for ${url}`
    );
  }
});
