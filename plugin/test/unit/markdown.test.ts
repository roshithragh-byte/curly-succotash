import assert from 'node:assert/strict';
import test from 'node:test';
import { renderSafeMarkdown } from '../../src/ui/markdown.ts';

test('AC-P1C-05: renderSafeMarkdown escapes HTML and blocks XSS payloads', () => {
  const payload = `<script>alert('xss')</script><img src=x onerror="alert(1)"><svg onload=alert(1)>`;
  const rendered = renderSafeMarkdown(payload);

  assert.equal(rendered.includes('<script>'), false);
  assert.equal(rendered.includes('<img'), false);
  assert.equal(rendered.includes('<svg'), false);
  assert.ok(rendered.includes('&lt;script&gt;'));
  assert.ok(rendered.includes('&#39;xss&#39;'));
});

test('AC-P1C-05: renderSafeMarkdown blocks unsafe link schemes and image tags while allowing https links', () => {
  const jsLink = renderSafeMarkdown('[click](javascript:alert(1))');
  assert.equal(jsLink.includes('<a '), false);
  assert.equal(jsLink.includes('href='), false);

  const dataLink = renderSafeMarkdown('[data](data:text/html,<script>alert(1)</script>)');
  assert.equal(dataLink.includes('<a '), false);

  const imgTag = renderSafeMarkdown('![tracker](https://evil.example/pixel.png)');
  assert.equal(imgTag.includes('<img'), false);

  const safeLink = renderSafeMarkdown('[Docs](https://example.com/docs?a=1&b=2)');
  assert.ok(safeLink.includes('<a href="https://example.com/docs?a=1&amp;b=2"'));
  assert.ok(safeLink.includes('rel="noopener noreferrer"'));
});

test('AC-P1C-05: renderSafeMarkdown handles code blocks, inline code, and unclosed fences safely', () => {
  const md = [
    'Use `**not-bold**` and:',
    '```ts',
    'const x = "<b>hi</b>";',
    '```',
    'And **bold** text.',
  ].join('\n');

  const rendered = renderSafeMarkdown(md);
  assert.ok(rendered.includes('<code>**not-bold**</code>'));
  assert.ok(rendered.includes('<pre><code>const x = &quot;&lt;b&gt;hi&lt;/b&gt;&quot;;</code></pre>'));
  assert.ok(rendered.includes('<strong>bold</strong>'));

  const unclosed = renderSafeMarkdown('```ts\nconst a = 1;');
  assert.equal(unclosed.includes('<pre>'), false);
});
