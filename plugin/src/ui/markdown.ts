export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function renderSafeMarkdown(text: string): string {
  if (!text) return '';

  const tokens: string[] = [];
  const stash = (html: string): string => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000BTW_TOK_${idx}\u0000`;
  };

  let out = escapeHtml(text);

  // 1. Fenced code blocks (unclosed fences stay escaped text)
  out = out.replace(/```[^\n`]*\n?([\s\S]*?)```/g, (_match, code: string) => {
    const clean = code.replace(/\n$/, '');
    return stash(`<pre><code>${clean}</code></pre>`);
  });

  // 2. Inline code spans
  out = out.replace(/`([^`\n]+)`/g, (_match, code: string) => {
    return stash(`<code>${code}</code>`);
  });

  // 3. Links (exclude image syntax ![alt](url) so no <img> is emitted)
  out = out.replace(/(?<!!)\[([^\]\n]+)\]\(([^)\s]+)\)/g, (full, label: string, encodedUrl: string) => {
    const rawUrl = encodedUrl
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
    if (!isSafeHttpUrl(rawUrl)) {
      return full;
    }
    const safeHref = escapeHtml(rawUrl);
    return stash(
      `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${label}</a>`
    );
  });

  // 4. Bold and italic
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>');

  // 5. Line breaks
  out = out.replace(/\n/g, '<br>');

  // 6. Restore stashed blocks/spans
  out = out.replace(/\u0000BTW_TOK_(\d+)\u0000/g, (_m, idxStr: string) => {
    return tokens[Number(idxStr)] ?? '';
  });

  return out;
}
