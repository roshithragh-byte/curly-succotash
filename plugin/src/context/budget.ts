import { MAX_CONTEXT_BYTES } from '../config/limits.ts';
import { redactSecretsWithReport, stripControlChars } from '../config/redaction.ts';
import type { BudgetedContextResult, ContextItem } from './types.ts';

const TRUNCATION_MARKER = '\n[TRUNCATED: context budget reached]';
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

const UNTRUSTED_CONTEXT_TAG_PREFIX = /<(?=\s*\/?\s*untrusted_context\b)/gi;

export function escapeUntrustedContextDelimiters(input: string): string {
  if (!input) return input;
  return input.replace(UNTRUSTED_CONTEXT_TAG_PREFIX, '&lt;');
}

function utf8ByteLength(str: string): number {
  return utf8Encoder.encode(str).length;
}

function truncateUtf8(str: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  const bytes = utf8Encoder.encode(str);
  if (bytes.length <= maxBytes) return str;
  let end = maxBytes;
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) {
    end--;
  }
  return utf8Decoder.decode(bytes.subarray(0, end));
}

export function assembleContextBudget(
  items: ContextItem[],
  maxBytes: number = MAX_CONTEXT_BYTES
): BudgetedContextResult {
  const selected = items.filter((item) => item.selected === true && item.content.trim().length > 0);
  const chunks: string[] = [];
  const includedSources: BudgetedContextResult['includedSources'] = [];
  let usedBytes = 0;
  let anyTruncated = false;
  let totalRedacted = 0;

  for (const item of selected) {
    const cleaned = stripControlChars(item.content.trim());
    const { text: redacted, redactedCount } = redactSecretsWithReport(cleaned);
    const safeBody = escapeUntrustedContextDelimiters(redacted);
    totalRedacted += redactedCount + (item.redactedCount ?? 0);

    const safeLabel = escapeUntrustedContextDelimiters(stripControlChars(item.label));
    const header = `[Source: ${safeLabel} | Type: ${item.type}]\n`;
    const separator = chunks.length > 0 ? '\n\n' : '';
    const fullBlock = `${separator}${header}${safeBody}`;
    const fullBytes = utf8ByteLength(fullBlock);

    if (usedBytes + fullBytes <= maxBytes) {
      chunks.push(fullBlock);
      usedBytes += fullBytes;
      includedSources.push({
        id: item.id,
        type: item.type,
        label: item.label,
        bytes: fullBytes,
        truncated: Boolean(item.truncated),
        redactedCount: redactedCount + (item.redactedCount ?? 0),
      });
      if (item.truncated) anyTruncated = true;
      continue;
    }

    const markerBytes = utf8ByteLength(TRUNCATION_MARKER);
    const overhead = utf8ByteLength(`${separator}${header}`) + markerBytes;
    const remainingForBody = maxBytes - usedBytes - overhead;
    if (remainingForBody > 0) {
      const partialBody = truncateUtf8(safeBody, remainingForBody);
      const partialBlock = `${separator}${header}${partialBody}${TRUNCATION_MARKER}`;
      const partialBytes = utf8ByteLength(partialBlock);
      chunks.push(partialBlock);
      usedBytes += partialBytes;
      includedSources.push({
        id: item.id,
        type: item.type,
        label: item.label,
        bytes: partialBytes,
        truncated: true,
        redactedCount: redactedCount + (item.redactedCount ?? 0),
      });
    }
    anyTruncated = true;
    break;
  }

  const formattedText = chunks.join('');
  return {
    formattedText,
    totalBytes: utf8ByteLength(formattedText),
    truncated: anyTruncated,
    redactedCount: totalRedacted,
    includedSources,
  };
}
