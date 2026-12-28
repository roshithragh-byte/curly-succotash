import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ProviderId } from '../../src/config/policy.ts';
import { collectWorkspaceSnapshot } from '../../src/context/snapshot.ts';
import { createBtwServer } from '../../src/server.ts';
import { formatExternalTransmissionNotice } from '../../src/ui/state.ts';

test('Task B: provider-by-provider outbound payload, endpoint routing, and credential/unselected exclusion', async () => {
  const cases: Array<{
    provider: ProviderId;
    envKey: string;
    envVal: string;
    expectedUrl: string;
    expectXTitle: boolean;
  }> = [
    {
      provider: 'nvidia',
      envKey: 'NVIDIA_API_KEY',
      envVal: 'nvapi-OutboundTestKey111',
      expectedUrl: 'https://integrate.api.nvidia.com/v1/chat/completions',
      expectXTitle: false,
    },
    {
      provider: 'openrouter',
      envKey: 'OPENROUTER_API_KEY',
      envVal: 'sk-or-v1-OutboundTestKey222',
      expectedUrl: 'https://openrouter.ai/api/v1/chat/completions',
      expectXTitle: true,
    },
    {
      provider: 'huggingface',
      envKey: 'HF_TOKEN',
      envVal: 'hf_OutboundTestKey333333',
      expectedUrl: 'https://router.huggingface.co/v1/chat/completions',
      expectXTitle: false,
    },
  ];

  for (const tc of cases) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `btw-tx-${tc.provider}-`));
    const repoDir = path.join(tmpDir, 'repo');
    fs.mkdirSync(repoDir, { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'app.ts'), 'export const ok = 1;\n', 'utf8');
    fs.writeFileSync(path.join(repoDir, '.env'), 'TOP_SECRET=do-not-send\n', 'utf8');

    const captured: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const spyFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured.push({
        url: String(url),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: String(init?.body ?? ''),
      });
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'ok' } }] }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const server = createBtwServer({
      dataDir: path.join(tmpDir, 'data'),
      cwd: repoDir,
      fetchImpl: spyFetch,
      env: { [tc.envKey]: tc.envVal },
    });
    const client = new Client({ name: 'tx-client', version: '1.0.0' });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);

    try {
      const snap = await collectWorkspaceSnapshot(repoDir, async (_cmd, args) => {
        if (args.includes('rev-parse')) return 'main';
        if (args.includes('status')) return 'M .env\n M app.ts';
        return '';
      });

      const res = await client.callTool({
        name: 'btw_ask',
        arguments: {
          provider: tc.provider,
          question: 'Summarize with nvapi-QuestionSecret999',
          history: [{ role: 'user', text: 'Prior turn' }],
          contextItems: [
            {
              id: 'manual',
              type: 'manual',
              label: 'Manual note',
              content: 'UNSELECTED_REPO_CONTENT_DO_NOT_SEND',
              selected: false,
            },
            {
              id: 'workspace_snapshot',
              type: 'workspace_snapshot',
              label: 'Workspace snapshot',
              content: JSON.stringify(snap, null, 2),
              selected: true,
            },
          ],
        },
      });
      assert.equal(res.isError, undefined);
      assert.equal(captured.length, 1);
      const req = captured[0];
      assert.equal(req.url, tc.expectedUrl);
      assert.equal(req.headers.Authorization, `Bearer ${tc.envVal}`);
      if (tc.expectXTitle) {
        assert.equal(req.headers['X-Title'], 'Axiom');
      } else {
        assert.equal(req.headers['X-Title'], undefined);
      }

      const parsed = JSON.parse(req.body) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
      };
      // Only model, messages, temperature, and max_tokens are transmitted in JSON body
      assert.deepEqual(Object.keys(parsed).sort(), ['max_tokens', 'messages', 'model', 'temperature']);
      // API key never appears inside JSON body
      assert.equal(req.body.includes(tc.envVal), false);
      // Unselected context, excluded credential path, and question secret never appear
      assert.equal(req.body.includes('UNSELECTED_REPO_CONTENT_DO_NOT_SEND'), false);
      assert.equal(req.body.includes('QuestionSecret999'), false);
      assert.equal(req.body.includes('TOP_SECRET'), false);
      assert.equal(req.body.includes('.env'), false);
      // Selected non-credential context IS inside <untrusted_context>
      assert.ok(req.body.includes('app.ts'));
      assert.ok(req.body.includes('[REDACTED_NVIDIA_KEY]'));
      assert.ok(req.body.includes('<untrusted_context>'));
    } finally {
      await Promise.all([client.close(), server.close()]);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
});

test('Task B: formatExternalTransmissionNotice discloses provider host, payload, redaction limits, and third-party policies', () => {
  const expected: Array<[ProviderId, string, string]> = [
    ['nvidia', 'NVIDIA NIM', 'integrate.api.nvidia.com'],
    ['openrouter', 'OpenRouter', 'openrouter.ai'],
    ['huggingface', 'Hugging Face', 'router.huggingface.co'],
  ];

  for (const [id, name, host] of expected) {
    const notice = formatExternalTransmissionNotice(id, 1);
    assert.ok(notice.includes(name));
    assert.ok(notice.includes(host));
    assert.ok(notice.includes('1 match'));
    assert.ok(notice.toLowerCase().includes('pattern'));
    assert.ok(notice.toLowerCase().includes('may not be detected'));
    assert.ok(notice.toLowerCase().includes('provider'));
    assert.ok(notice.toLowerCase().includes('retention') || notice.toLowerCase().includes('policies'));
    assert.equal(/zero[\s-]retention|no[\s-]training guaranteed/i.test(notice), false);
  }
});
