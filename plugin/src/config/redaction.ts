const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  {
    pattern: /\bnvapi-[A-Za-z0-9_-]{6,}\b/g,
    replacement: '[REDACTED_NVIDIA_KEY]',
  },
  {
    pattern: /\bsk-or-(?:v1-)?[A-Za-z0-9_-]{6,}\b/g,
    replacement: '[REDACTED_OPENROUTER_KEY]',
  },
  {
    pattern: /\bhf_[A-Za-z0-9]{6,}\b/g,
    replacement: '[REDACTED_HF_TOKEN]',
  },
  {
    pattern: /\b(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    replacement: '[REDACTED_GITHUB_TOKEN]',
  },
  {
    pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g,
    replacement: '[REDACTED_GOOGLE_KEY]',
  },
  {
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
    replacement: '[REDACTED_AWS_KEY]',
  },
  {
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
    replacement: '[REDACTED_SLACK_TOKEN]',
  },
  {
    pattern: /\b(Bearer)\s+[A-Za-z0-9._~+/=-]{6,}/gi,
    replacement: '$1 [REDACTED_TOKEN]',
  },
];

export function stripControlChars(input: string): string {
  if (!input) return input;
  // Strip ANSI escape sequences (CSI/OSC) and ASCII control chars except \n, \r, \t
  return input
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
}

function redactPrivateKeyBlocks(input: string): { text: string; count: number } {
  const beginPrefix = '-----BEGIN ';
  const headerSuffix = 'PRIVATE KEY-----';
  let out = '';
  let cursor = 0;
  let count = 0;

  while (cursor < input.length) {
    const start = input.indexOf(beginPrefix, cursor);
    if (start === -1) {
      out += input.slice(cursor);
      break;
    }
    const headerEnd = input.indexOf(headerSuffix, start + beginPrefix.length);
    if (headerEnd === -1 || headerEnd - start > 64) {
      out += input.slice(cursor, start + beginPrefix.length);
      cursor = start + beginPrefix.length;
      continue;
    }
    const label = input.slice(start + beginPrefix.length, headerEnd);
    if (!/^[A-Z0-9 ]*$/.test(label)) {
      out += input.slice(cursor, start + beginPrefix.length);
      cursor = start + beginPrefix.length;
      continue;
    }
    const endMarker = `-----END ${label}${headerSuffix}`;
    const bodyStart = headerEnd + headerSuffix.length;
    const endIdx = input.indexOf(endMarker, bodyStart);
    if (endIdx === -1) {
      out += input.slice(cursor, bodyStart);
      cursor = bodyStart;
      continue;
    }
    out += input.slice(cursor, start) + '[REDACTED_PRIVATE_KEY]';
    count++;
    cursor = endIdx + endMarker.length;
  }

  return { text: out, count };
}

export function redactSecretsWithReport(input: string): {
  text: string;
  redactedCount: number;
} {
  if (!input) return { text: input, redactedCount: 0 };
  const pk = redactPrivateKeyBlocks(input);
  let result = pk.text;
  let redactedCount = pk.count;
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    result = result.replace(pattern, (...args) => {
      redactedCount++;
      if (replacement.includes('$1') && typeof args[1] === 'string') {
        return replacement.replace('$1', args[1]);
      }
      return replacement;
    });
  }
  return { text: result, redactedCount };
}

export function redactSecrets(input: string): string {
  return redactSecretsWithReport(input).text;
}
