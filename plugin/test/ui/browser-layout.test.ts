import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';

const CHROME_PATH = '/usr/bin/google-chrome';

function buildMockSplitHostHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; height: 100vh; width: 100vw; overflow: hidden; font-family: sans-serif; }
  .workspace { display: flex; width: 100%; height: 100%; }
  #primary-chat { flex: 1; min-width: 300px; padding: 16px; border-right: 1px solid #333; background: #0f1117; color: #eee; }
  #btw-pane { width: 380px; min-width: 300px; height: 100%; }
  #btw-frame { width: 100%; height: 100%; border: 0; }
  @media (max-width: 960px) {
    #btw-pane { width: 320px; }
  }
</style>
</head>
<body>
  <div class="workspace">
    <div id="primary-chat">
      <h2>Primary Conversation</h2>
      <div id="promoted-log"></div>
      <input id="primary-input" type="text" placeholder="Primary chat input" />
    </div>
    <div id="btw-pane">
      <iframe id="btw-frame" src="/app.html"></iframe>
    </div>
  </div>
  <script>
    window.__promotedMessages = [];
    const frame = document.getElementById('btw-frame');
    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.method === 'ui/initialize') {
        frame.contentWindow.postMessage({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            protocolVersion: '2026-01-26',
            hostInfo: { name: 'mock-split-host', version: '1.0.0' },
            hostCapabilities: {
              openLinks: {},
              serverTools: {},
              message: { text: {} },
            },
            hostContext: { theme: 'dark', displayMode: 'inline' },
          },
        }, '*');
      } else if (msg.method === 'ui/notifications/initialized') {
        frame.contentWindow.postMessage({
          jsonrpc: '2.0',
          method: 'ui/notifications/tool-result',
          params: {
            content: [{ type: 'text', text: 'Opened' }],
            structuredContent: {
              context: '',
              question: '',
              provider: 'nvidia',
              hasApiKey: false,
              providerStatus: { nvidia: false, openrouter: false, huggingface: false },
            },
          },
        }, '*');
      } else if (msg.method === 'tools/call') {
        const name = msg.params?.name;
        const args = msg.params?.arguments || {};
        let result = { content: [], structuredContent: {} };
        if (name === 'btw_list_models') {
          result = {
            content: [{ type: 'text', text: 'Loaded' }],
            structuredContent: {
              provider: args.provider || 'nvidia',
              chatModels: ['openai/gpt-4o-mini', 'nvidia/nemotron-3.5-lightning-30b-a3b'],
              allModels: ['openai/gpt-4o-mini', 'nvidia/nemotron-3.5-lightning-30b-a3b'],
              models: [{ id: 'openai/gpt-4o-mini', provider: 'openrouter', contextLength: 131072, capabilities: { chat: true, vision: true }, capabilitySource: 'provider_metadata' }],
              live: true,
            },
          };
        } else if (name === 'btw_set_key') {
          result = { content: [{ type: 'text', text: 'Saved' }], structuredContent: { hasApiKey: true, provider: args.provider || 'nvidia' } };
        } else if (name === 'btw_workspace_snapshot') {
          result = {
            content: [{ type: 'text', text: '{}' }],
            structuredContent: {
              snapshot: { cwd: '/repo', git_branch: 'main', modified_files: [], top_level_entries: ['README.md'] },
            },
          };
        } else if (name === 'btw_ask') {
          result = {
            content: [{ type: 'text', text: 'Use \`git status -sb\`.' }],
            structuredContent: {
              answer: 'Use \`git status -sb\`.',
              model: args.model || 'openai/gpt-4o-mini',
              provider: args.provider || 'openrouter',
              requestId: args.requestId || 'req-1',
              latencyMs: 42,
              usage: { totalTokens: 15 },
            },
          };
        }
        frame.contentWindow.postMessage({ jsonrpc: '2.0', id: msg.id, result }, '*');
      } else if (msg.method === 'ui/message') {
        const text = msg.params?.content?.[0]?.text || '';
        window.__promotedMessages.push(text);
        const p = document.createElement('div');
        p.textContent = text;
        document.getElementById('promoted-log').appendChild(p);
        frame.contentWindow.postMessage({ jsonrpc: '2.0', id: msg.id, result: {} }, '*');
      }
    });
  </script>
</body>
</html>`;
}

test('Playwright browser QA (mock split-screen host): dist/app.html coexists with primary pane, resizes cleanly, and handles interactions', async () => {
  assert.ok(fs.existsSync(CHROME_PATH), `Expected Chrome binary at ${CHROME_PATH}`);

  const appHtmlPath = path.resolve(process.cwd(), 'dist', 'app.html');
  const appHtml = fs.readFileSync(appHtmlPath, 'utf8');
  const hostHtml = buildMockSplitHostHtml();

  const server = http.createServer((req, res) => {
    if (req.url === '/app.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(appHtml);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(hostHtml);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(baseUrl, { waitUntil: 'networkidle' });

    const frame = page.frameLocator('#btw-frame');
    await frame.locator('#send-btn').waitFor({ state: 'visible' });

    // 1. Split-screen coexistence: BTW sits on the right, primary chat stays visible & usable on the left
    const primaryBox = await page.locator('#primary-chat').boundingBox();
    const btwBox = await page.locator('#btw-frame').boundingBox();
    assert.ok(primaryBox && btwBox);
    assert.ok(primaryBox.width >= 300);
    assert.ok(btwBox.x >= primaryBox.x + primaryBox.width - 2);

    await page.locator('#primary-input').fill('Primary message still works');
    assert.equal(await page.locator('#primary-input').inputValue(), 'Primary message still works');

    // 2. Resize to narrower split-screen (~320px right pane) and check no horizontal overflow inside iframe
    await page.setViewportSize({ width: 900, height: 700 });
    const overflow = await frame.locator('html').evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(
      overflow.scrollWidth <= overflow.innerWidth,
      `Expected no horizontal overflow, got scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`
    );

    // 3. Key save, provider/mode selection, ask, render, and promotion
    // Verify API key field is masked by default and toggleable
    assert.equal(await frame.locator('#key-input').getAttribute('type'), 'password');
    await frame.locator('#key-reveal-btn').click();
    assert.equal(await frame.locator('#key-input').getAttribute('type'), 'text');
    await frame.locator('#key-reveal-btn').click();
    assert.equal(await frame.locator('#key-input').getAttribute('type'), 'password');

    await frame.locator('#key-input').fill('nvapi-browser-test-1234');
    await frame.locator('#key-save').click();
    await frame.locator('#key-panel').waitFor({ state: 'hidden' });

    // Open floating model selector popover to switch provider
    await frame.locator('#model-chip-btn').click();
    await frame.locator('#model-popover').waitFor({ state: 'visible' });
    await frame.locator('#provider-select').selectOption('openrouter');
    // Close popover with Escape key (keyboard navigation check)
    await frame.locator('#provider-select').press('Escape');
    await frame.locator('#model-popover').waitFor({ state: 'hidden' });

    await frame.locator('#mode-select').selectOption('debug');
    // Empty composer disables send
    assert.equal(await frame.locator('#send-btn').isDisabled(), true);
    await frame.locator('#prompt-input').fill('How to check git status?');
    assert.equal(await frame.locator('#send-btn').isDisabled(), false);
    await frame.locator('#send-btn').click();

    await frame.locator('.msg-assistant .msg-body').waitFor({ state: 'visible' });
    const replyText = await frame.locator('.msg-assistant .msg-body').textContent();
    assert.ok(replyText?.includes('git status -sb'));

    // Copy & Send to main chat buttons present
    const promoteBtn = frame.locator('button', { hasText: 'Send to main chat' });
    await promoteBtn.click();
    await frame.locator('button', { hasText: 'Sent' }).waitFor({ state: 'visible' });

    const promoted = await page.evaluate(() => (window as unknown as { __promotedMessages: string[] }).__promotedMessages);
    assert.equal(promoted.length, 1);
    assert.ok(promoted[0].startsWith('[From Axiom]\n'));

    // 4. Context preview redaction & disclosure regression
    await frame.locator('#context-toggle').click();
    await frame.locator('#context-box').fill('Synthetic marker nvapi-FakeTestKey12345');
    await frame.locator('#snapshot-btn').click();

    const redactedPreview = frame.locator('#context-redacted-preview');
    await redactedPreview.waitFor({ state: 'visible' });
    const previewText = (await redactedPreview.textContent()) ?? '';
    assert.ok(previewText.includes('[REDACTED_NVIDIA_KEY]'));
    assert.equal(previewText.includes('FakeTestKey12345'), false);

    // Editable textarea retains user's original text
    assert.equal(
      await frame.locator('#context-box').inputValue(),
      'Synthetic marker nvapi-FakeTestKey12345'
    );

    // Disclosure reflects match count and non-exhaustive pattern warning
    const noticeText = (await frame.locator('#external-notice').textContent()) ?? '';
    assert.ok(noticeText.includes('1 match'));
    assert.ok(noticeText.toLowerCase().includes('pattern'));
    assert.ok(noticeText.toLowerCase().includes('may not be detected'));
  } finally {
    await browser.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Axiom UI refinement QA: 320/360/390/420px responsiveness, code block scroll isolation, popover bounds, context browser, reduced motion, and error/loading mutual exclusion', async () => {
  assert.ok(fs.existsSync(CHROME_PATH), `Expected Chrome binary at ${CHROME_PATH}`);

  const appHtmlPath = path.resolve(process.cwd(), 'dist', 'app.html');
  const appHtml = fs.readFileSync(appHtmlPath, 'utf8');
  const hostHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  html, body { margin: 0; padding: 0; height: 100vh; width: 100vw; overflow: hidden; }
  #btw-frame { width: 100%; height: 100%; border: 0; display: block; }
</style>
</head>
<body>
  <iframe id="btw-frame" src="/app.html"></iframe>
  <script>
    window.__failNext = false;
    window.__hangNext = false;
    const frame = document.getElementById('btw-frame');
    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.method === 'ui/initialize') {
        frame.contentWindow.postMessage({
          jsonrpc: '2.0', id: msg.id,
          result: {
            protocolVersion: '2026-01-26',
            hostInfo: { name: 'qa', version: '1.0.0' },
            hostCapabilities: { openLinks: {}, serverTools: {}, message: { text: {} } },
            hostContext: { theme: 'dark', displayMode: 'inline' },
          },
        }, '*');
      } else if (msg.method === 'ui/notifications/initialized') {
        frame.contentWindow.postMessage({
          jsonrpc: '2.0',
          method: 'ui/notifications/tool-result',
          params: {
            content: [{ type: 'text', text: 'Opened' }],
            structuredContent: {
              context: '', question: '', provider: 'nvidia',
              hasApiKey: true,
              providerStatus: { nvidia: true, openrouter: true, huggingface: false },
            },
          },
        }, '*');
      } else if (msg.method === 'tools/call') {
        const name = msg.params?.name;
        const args = msg.params?.arguments || {};
        if (name === 'btw_list_models') {
          frame.contentWindow.postMessage({
            jsonrpc: '2.0', id: msg.id,
            result: {
              content: [],
              structuredContent: {
                provider: args.provider || 'nvidia',
                chatModels: ['nvidia/nemotron-3.5-lightning-30b-a3b'],
                allModels: ['nvidia/nemotron-3.5-lightning-30b-a3b'],
                models: [{ id: 'nvidia/nemotron-3.5-lightning-30b-a3b', provider: 'nvidia', contextLength: 131072, capabilities: { chat: true }, capabilitySource: 'provider_metadata' }],
                live: true,
              },
            },
          }, '*');
        } else if (name === 'btw_workspace_snapshot') {
          frame.contentWindow.postMessage({
            jsonrpc: '2.0', id: msg.id,
            result: {
              content: [],
              structuredContent: {
                snapshot: { cwd: '/repo', git_branch: 'main', modified_files: ['src/app.ts'], top_level_entries: ['README.md', 'src/app.ts'] },
              },
            },
          }, '*');
        } else if (name === 'btw_read_file_excerpt') {
          frame.contentWindow.postMessage({
            jsonrpc: '2.0', id: msg.id,
            result: {
              content: [],
              structuredContent: {
                contextItem: {
                  id: 'file:' + args.path,
                  type: 'file_excerpt',
                  label: 'File: ' + args.path + ' (L1-L20)',
                  sourcePath: args.path,
                  content: 'export const strictlySelected = true;',
                  selected: true,
                },
              },
            },
          }, '*');
        } else if (name === 'btw_ask') {
          if (window.__hangNext) {
            window.__hangNext = false;
            return;
          }
          if (window.__failNext) {
            window.__failNext = false;
            frame.contentWindow.postMessage({
              jsonrpc: '2.0', id: msg.id,
              result: {
                isError: true,
                content: [{ type: 'text', text: 'Rate limit exceeded.' }],
                structuredContent: {
                  error: 'rate_limited',
                  message: 'Rate limit exceeded.',
                  normalizedError: { code: 'rate_limited', message: 'Rate limit exceeded.', provider: 'nvidia', httpStatus: 429, retryable: true },
                },
              },
            }, '*');
            return;
          }
          const longCode = 'const veryLongIdentifierNameForHorizontalOverflowRegressionCheck = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";';
          frame.contentWindow.postMessage({
            jsonrpc: '2.0', id: msg.id,
            result: {
              content: [{ type: 'text', text: '\`\`\`ts\\n' + longCode + '\\n\`\`\`' }],
              structuredContent: {
                answer: '\`\`\`ts\\n' + longCode + '\\n\`\`\`',
                model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
                provider: 'nvidia',
                requestId: args.requestId || 'r1',
                latencyMs: 55,
              },
            },
          }, '*');
        } else if (name === 'btw_cancel') {
          frame.contentWindow.postMessage({
            jsonrpc: '2.0', id: msg.id,
            result: { content: [], structuredContent: { cancelled: true, requestId: args.requestId, status: 'cancelled' } },
          }, '*');
        }
      }
    });
  </script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(req.url === '/app.html' ? appHtml : hostHtml);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  try {
    const context = await browser.newContext({ viewport: { width: 320, height: 760 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    const frame = page.frameLocator('#btw-frame');
    await frame.locator('#send-btn').waitFor({ state: 'visible' });

    // 1. Reduced motion check
    const btnDuration = await frame.locator('#model-chip-btn').evaluate((el) => getComputedStyle(el).transitionDuration);
    assert.ok(parseFloat(btnDuration) <= 0.01, `Expected reduced motion transition <= 0.01s, got ${btnDuration}`);

    // 2. Context Browser pending selection + Done commits cleanly
    await frame.locator('#context-chips-row button', { hasText: 'Add' }).click();
    await frame.locator('#context-browser').waitFor({ state: 'visible' });
    await frame.locator('.browser-row', { hasText: 'src/app.ts' }).click();
    assert.ok((await frame.locator('#browser-status-sub').textContent())?.includes('1 pending'));
    await frame.locator('#browser-done-btn').click();
    await frame.locator('#context-browser').waitFor({ state: 'hidden' });
    assert.ok((await frame.locator('#context-count-badge').textContent())?.includes('1 selected'));

    // 3. Long code block response — check overflow across 320, 360, 390, 420px
    await frame.locator('#prompt-input').fill('Show a very long code line');
    await frame.locator('#send-btn').click();
    await frame.locator('.code-block pre').waitFor({ state: 'visible' });

    for (const width of [320, 360, 390, 420]) {
      await page.setViewportSize({ width, height: 760 });
      const metrics = await frame.locator('html').evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        preScroll: document.querySelector('.code-block pre')?.scrollWidth ?? 0,
        preClient: document.querySelector('.code-block pre')?.clientWidth ?? 0,
      }));
      assert.ok(
        metrics.scrollWidth <= metrics.innerWidth,
        `Horizontal overflow at ${width}px: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
      );
      assert.ok(
        metrics.preScroll > metrics.preClient,
        `Expected independent horizontal scroll on long code block at ${width}px`
      );
    }

    // 4. Popover stays within 320px viewport bounds
    await page.setViewportSize({ width: 320, height: 760 });
    await frame.locator('#model-chip-btn').click();
    const popBox = await frame.locator('#model-popover').boundingBox();
    assert.ok(popBox && popBox.x >= 0 && popBox.x + popBox.width <= 320, `Popover out of bounds: ${JSON.stringify(popBox)}`);
    await frame.locator('#model-chip-btn').press('Escape');
    await frame.locator('#model-popover').waitFor({ state: 'hidden' });

    // 5. Submitting -> Stop cancellation state
    await page.evaluate(() => { (window as unknown as { __hangNext: boolean }).__hangNext = true; });
    await frame.locator('#prompt-input').fill('Wait forever');
    await frame.locator('#send-btn').click();
    await frame.locator('#cancel-btn').waitFor({ state: 'visible' });
    await frame.locator('.loading-card').waitFor({ state: 'visible' });
    await frame.locator('#cancel-btn').click();
    await frame.locator('.cancelled-card').waitFor({ state: 'visible' });
    assert.equal(await frame.locator('.loading-card').count(), 0);

    // 6. Failed state (HTTP 429) must NOT show active loading skeleton
    await page.evaluate(() => { (window as unknown as { __failNext: boolean }).__failNext = true; });
    await frame.locator('#prompt-input').fill('Trigger 429 error');
    await frame.locator('#send-btn').click();
    await frame.locator('.error-card').waitFor({ state: 'visible' });
    assert.equal(await frame.locator('.loading-card').count(), 0, 'Failed request must not show active loading state');
    assert.ok((await frame.locator('#header-status-label').textContent())?.includes('429'));
  } finally {
    await browser.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Review CRITICAL C1/C6/C7/C8 regressions: XSS-safe loading card, git status prefix parsing, stale loadModels guard, and key input clear on provider switch', async () => {
  assert.ok(fs.existsSync(CHROME_PATH), `Expected Chrome binary at ${CHROME_PATH}`);
  const appHtml = fs.readFileSync(path.resolve(process.cwd(), 'dist', 'app.html'), 'utf8');
  const hostHtml = `<!DOCTYPE html>
<html><body style="margin:0;height:100vh;width:100vw;overflow:hidden;">
<iframe id="btw-frame" src="/app.html" style="width:390px;height:800px;border:0;"></iframe>
<script>
  window.__readPaths = [];
  window.__xssTriggered = false;
  const frame = document.getElementById('btw-frame');
  let listCount = 0;
  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.method === 'ui/initialize') {
      frame.contentWindow.postMessage({
        jsonrpc: '2.0', id: msg.id,
        result: { protocolVersion: '2026-01-26', hostInfo: { name: 'qa', version: '1' }, hostCapabilities: { openLinks: {}, serverTools: {}, message: { text: {} } }, hostContext: { theme: 'dark', displayMode: 'inline' } },
      }, '*');
    } else if (msg.method === 'ui/notifications/initialized') {
      frame.contentWindow.postMessage({
        jsonrpc: '2.0', method: 'ui/notifications/tool-result',
        params: { content: [], structuredContent: { provider: 'nvidia', hasApiKey: true, providerStatus: { nvidia: true, openrouter: true, huggingface: false } } },
      }, '*');
    } else if (msg.method === 'tools/call') {
      const name = msg.params?.name;
      const args = msg.params?.arguments || {};
      if (name === 'btw_list_models') {
        listCount++;
        const prov = args.provider || 'nvidia';
        // Delay first nvidia response so openrouter wins and stale nvidia must NOT overwrite it
        const delay = prov === 'nvidia' && listCount === 1 ? 150 : 10;
        setTimeout(() => {
          const models = prov === 'openrouter'
            ? ['openrouter/safe-model', 'vendor/<img src=x onerror="parent.__xssTriggered=true">']
            : ['nvidia/stale-model'];
          frame.contentWindow.postMessage({
            jsonrpc: '2.0', id: msg.id,
            result: { content: [], structuredContent: { provider: prov, chatModels: models, allModels: models, models: models.map((id) => ({ id, provider: prov, capabilitySource: 'unknown' })), live: true } },
          }, '*');
        }, delay);
      } else if (name === 'btw_workspace_snapshot') {
        frame.contentWindow.postMessage({
          jsonrpc: '2.0', id: msg.id,
          result: { content: [], structuredContent: { snapshot: { cwd: '/repo', git_branch: 'main', modified_files: [' M plugin/src/app.ts', '?? notes.md', 'R  old.ts -> renamed.ts'], top_level_entries: ['README.md'] } } },
        }, '*');
      } else if (name === 'btw_read_file_excerpt') {
        window.__readPaths.push(args.path);
        frame.contentWindow.postMessage({
          jsonrpc: '2.0', id: msg.id,
          result: { content: [], structuredContent: { contextItem: { id: 'file:' + args.path, type: 'file_excerpt', label: 'File: ' + args.path, sourcePath: args.path, content: 'ok', selected: true } } },
        }, '*');
      } else if (name === 'btw_ask') {
        // Hold open so loading card renders
        return;
      }
    }
  });
</script>
</body></html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(req.url === '/app.html' ? appHtml : hostHtml);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  try {
    const page = await browser.newPage({ viewport: { width: 420, height: 820 } });
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    const frame = page.frameLocator('#btw-frame');

    // C8: Unsaved key cleared when switching providers
    await frame.locator('#key-toggle').click();
    await frame.locator('#key-input').fill('nvapi-unsaved-secret-1234');
    await frame.locator('#other-providers-list button', { hasText: 'Manage' }).first().click();
    assert.equal(await frame.locator('#key-input').inputValue(), '', 'Unsaved key must clear when switching provider via Settings');
    await frame.locator('#settings-back-btn').click();

    // C7: Switch rapidly to openrouter while nvidia request is still in-flight
    await frame.locator('#model-chip-btn').click();
    await frame.locator('#provider-select').selectOption('openrouter');
    await page.waitForTimeout(250);
    const optionsText = await frame.locator('#model-select').textContent();
    assert.ok(optionsText?.includes('openrouter/safe-model'));
    assert.equal(optionsText?.includes('nvidia/stale-model'), false, 'Stale nvidia response must not overwrite openrouter catalog');

    // C1: Select malicious model ID and trigger loading card — verify no <img> or XSS execution
    await frame.locator('#model-select').selectOption('vendor/<img src=x onerror="parent.__xssTriggered=true">');
    await frame.locator('#model-chip-btn').press('Escape');
    await frame.locator('#prompt-input').fill('Check XSS');
    await frame.locator('#send-btn').click();
    await frame.locator('.loading-card').waitFor({ state: 'visible' });
    assert.equal(await frame.locator('.loading-card img').count(), 0, 'Loading card must escape model ID via textContent');
    assert.equal(await page.evaluate(() => (window as unknown as { __xssTriggered: boolean }).__xssTriggered), false);

    // C6: Context Browser strips git status --short prefixes & handles renames
    await frame.locator('#context-chips-row button', { hasText: 'Add' }).click();
    await frame.locator('#context-browser').waitFor({ state: 'visible' });
    await frame.locator('.browser-row', { hasText: 'plugin/src/app.ts' }).click();
    await frame.locator('.browser-row', { hasText: 'notes.md' }).click();
    await frame.locator('.browser-row', { hasText: 'renamed.ts' }).click();
    await frame.locator('#browser-done-btn').click();
    await frame.locator('#context-browser').waitFor({ state: 'hidden' });
    const readPaths = await page.evaluate(() => (window as unknown as { __readPaths: string[] }).__readPaths);
    assert.deepEqual(readPaths.sort(), ['notes.md', 'plugin/src/app.ts', 'renamed.ts']);
  } finally {
    await browser.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
